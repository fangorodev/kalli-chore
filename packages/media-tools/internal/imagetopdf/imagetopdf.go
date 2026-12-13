// Package imagetopdf converts raster images into a single PDF document.
//
// Each input image becomes one page. Images are decoded, composited over a
// white background, and embedded as Flate-compressed RGB image XObjects.
package imagetopdf

import (
	"bytes"
	"compress/zlib"
	"errors"
	"fmt"
	"image"
	_ "image/gif"  // register the GIF decoder
	_ "image/jpeg" // register the JPEG decoder
	_ "image/png"  // register the PNG decoder
	"io"
	"math"
	"os"
	"strconv"
	"strings"
)

// Size is a page size in PDF points (1/72 inch).
type Size struct {
	Width  float64
	Height float64
}

// Common page sizes.
var (
	A4     = Size{Width: 595.276, Height: 841.89}
	Letter = Size{Width: 612, Height: 792}
)

// Options configures a conversion.
type Options struct {
	// Page is the page size. When Width or Height is zero, every page matches
	// the pixel size of its image at 72 DPI.
	Page Size
	// Margin is the page margin in points. It is ignored when Page is zero.
	Margin float64
}

// DefaultOptions returns the media-tools CLI defaults: A4 pages with a 1cm margin.
func DefaultOptions() Options {
	return Options{Page: A4, Margin: 28.3465}
}

// ErrNoImages is returned when Convert is called without any image paths.
var ErrNoImages = errors.New("no images provided")

// Convert reads the images at paths in order and writes a PDF document to w.
// Images are embedded in the order they are provided.
func Convert(w io.Writer, paths []string, opts Options) error {
	if len(paths) == 0 {
		return ErrNoImages
	}

	if opts.Page.Width < 0 || opts.Page.Height < 0 {
		return errors.New("page size must not be negative")
	}

	if opts.Margin < 0 {
		return errors.New("margin must not be negative")
	}

	pages := make([]pageLayout, 0, len(paths))

	for _, path := range paths {
		raster, err := loadRaster(path)
		if err != nil {
			return err
		}

		pages = append(pages, layout(raster, opts))
	}

	return writePDF(w, pages)
}

// raster is a decoded image in top-down RGB with three bytes per pixel.
type raster struct {
	width  int
	height int
	pixels []byte
}

func loadRaster(path string) (*raster, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	img, _, err := image.Decode(file)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}

	bounds := img.Bounds()

	if bounds.Dx() <= 0 || bounds.Dy() <= 0 {
		return nil, fmt.Errorf("%s: image has no pixels", path)
	}

	decoded := &raster{
		width:  bounds.Dx(),
		height: bounds.Dy(),
		pixels: make([]byte, bounds.Dx()*bounds.Dy()*3),
	}

	offset := 0

	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			// RGBA returns alpha-premultiplied 16-bit values, so compositing
			// over white is the premultiplied color plus the missing coverage.
			r, g, b, a := img.At(x, y).RGBA()
			decoded.pixels[offset] = compositeOverWhite(r, a)
			decoded.pixels[offset+1] = compositeOverWhite(g, a)
			decoded.pixels[offset+2] = compositeOverWhite(b, a)
			offset += 3
		}
	}

	return decoded, nil
}

func compositeOverWhite(channel, alpha uint32) uint8 {
	value := (channel + (0xffff - alpha)) >> 8
	if value > 0xff {
		value = 0xff
	}

	return uint8(value)
}

// pageLayout describes where and how one image is drawn on its page.
type pageLayout struct {
	raster *raster
	// Page size in points.
	width  float64
	height float64
	// Placement of the image on the page, in points from the bottom-left corner.
	x     float64
	y     float64
	drawW float64
	drawH float64
}

func layout(r *raster, opts Options) pageLayout {
	if opts.Page.Width <= 0 || opts.Page.Height <= 0 {
		return pageLayout{
			raster: r,
			width:  float64(r.width),
			height: float64(r.height),
			drawW:  float64(r.width),
			drawH:  float64(r.height),
		}
	}

	pageWidth := opts.Page.Width
	pageHeight := opts.Page.Height
	availableWidth := math.Max(pageWidth-2*opts.Margin, 1)
	availableHeight := math.Max(pageHeight-2*opts.Margin, 1)
	scale := math.Min(availableWidth/float64(r.width), availableHeight/float64(r.height))
	drawW := float64(r.width) * scale
	drawH := float64(r.height) * scale

	return pageLayout{
		raster: r,
		width:  pageWidth,
		height: pageHeight,
		x:      (pageWidth - drawW) / 2,
		y:      (pageHeight - drawH) / 2,
		drawW:  drawW,
		drawH:  drawH,
	}
}

func writePDF(w io.Writer, pages []pageLayout) error {
	var out bytes.Buffer
	out.WriteString("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")

	offsets := make([]int, 1, 1+2+len(pages)*3)

	writeObject := func(number int, body []byte) {
		offsets = append(offsets, out.Len())
		fmt.Fprintf(&out, "%d 0 obj\n", number)
		out.Write(body)
		out.WriteString("\nendobj\n")
	}

	writeObject(1, []byte("<< /Type /Catalog /Pages 2 0 R >>"))

	kids := make([]string, 0, len(pages))

	for index := range pages {
		kids = append(kids, fmt.Sprintf("%d 0 R", 3+index*3))
	}

	writeObject(2, []byte(fmt.Sprintf(
		"<< /Type /Pages /Count %d /Kids [%s] >>",
		len(pages),
		strings.Join(kids, " "),
	)))

	for index, p := range pages {
		pageNumber := 3 + index*3
		contentNumber := pageNumber + 1
		imageNumber := pageNumber + 2

		writeObject(pageNumber, []byte(fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %s %s] "+
				"/Resources << /XObject << /Im0 %d 0 R >> >> /Contents %d 0 R >>",
			formatNumber(p.width),
			formatNumber(p.height),
			imageNumber,
			contentNumber,
		)))

		content := fmt.Sprintf(
			"q\n%s 0 0 %s %s %s cm\n/Im0 Do\nQ\n",
			formatNumber(p.drawW),
			formatNumber(p.drawH),
			formatNumber(p.x),
			formatNumber(p.y),
		)

		writeObject(contentNumber, streamObject("", []byte(content)))

		compressed, err := deflate(p.raster.pixels)
		if err != nil {
			return fmt.Errorf("compress image %d: %w", index+1, err)
		}

		dict := fmt.Sprintf(
			"/Type /XObject /Subtype /Image /Width %d /Height %d "+
				"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode",
			p.raster.width,
			p.raster.height,
		)

		writeObject(imageNumber, streamObject(dict, compressed))
	}

	xrefOffset := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n", len(offsets))
	out.WriteString("0000000000 65535 f \n")

	for _, offset := range offsets[1:] {
		fmt.Fprintf(&out, "%010d 00000 n \n", offset)
	}

	fmt.Fprintf(
		&out,
		"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n",
		len(offsets),
		xrefOffset,
	)

	_, err := w.Write(out.Bytes())

	return err
}

func streamObject(dict string, data []byte) []byte {
	var body bytes.Buffer

	if dict == "" {
		fmt.Fprintf(&body, "<< /Length %d >>\n", len(data))
	} else {
		fmt.Fprintf(&body, "<< %s /Length %d >>\n", dict, len(data))
	}

	body.WriteString("stream\n")
	body.Write(data)
	body.WriteString("\nendstream")

	return body.Bytes()
}

func deflate(data []byte) ([]byte, error) {
	var compressed bytes.Buffer
	writer := zlib.NewWriter(&compressed)

	if _, err := writer.Write(data); err != nil {
		return nil, err
	}

	if err := writer.Close(); err != nil {
		return nil, err
	}

	return compressed.Bytes(), nil
}

func formatNumber(value float64) string {
	formatted := strconv.FormatFloat(value, 'f', 4, 64)

	if strings.Contains(formatted, ".") {
		formatted = strings.TrimRight(formatted, "0")
		formatted = strings.TrimSuffix(formatted, ".")
	}

	return formatted
}
