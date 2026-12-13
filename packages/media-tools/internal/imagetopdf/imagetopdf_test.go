package imagetopdf

import (
	"bytes"
	"compress/zlib"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func writePNG(t *testing.T, dir, name string, img image.Image) string {
	t.Helper()

	path := filepath.Join(dir, name)
	file, err := os.Create(path)

	if err != nil {
		t.Fatalf("create %s: %v", path, err)
	}

	if err := png.Encode(file, img); err != nil {
		t.Fatalf("encode %s: %v", path, err)
	}

	if err := file.Close(); err != nil {
		t.Fatalf("close %s: %v", path, err)
	}

	return path
}

func solidImage(width, height int, c color.Color) image.Image {
	img := image.NewNRGBA(image.Rect(0, 0, width, height))

	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.Set(x, y, c)
		}
	}

	return img
}

func TestConvertRejectsEmptyInput(t *testing.T) {
	var out bytes.Buffer

	err := Convert(&out, nil, DefaultOptions())

	if !errors.Is(err, ErrNoImages) {
		t.Fatalf("expected ErrNoImages, got %v", err)
	}

	if out.Len() != 0 {
		t.Fatalf("expected no output, got %d bytes", out.Len())
	}
}

func TestConvertEmbedsEveryImageAsAPage(t *testing.T) {
	dir := t.TempDir()
	wide := writePNG(t, dir, "wide.png", solidImage(4, 2, color.NRGBA{R: 255, A: 255}))
	tall := writePNG(t, dir, "tall.png", solidImage(3, 5, color.NRGBA{B: 255, A: 255}))

	var out bytes.Buffer

	err := Convert(&out, []string{wide, tall}, Options{Page: Size{}})

	if err != nil {
		t.Fatalf("convert: %v", err)
	}

	pdf := out.String()

	for _, want := range []string{
		"%PDF-1.7",
		"/Count 2",
		"/MediaBox [0 0 4 2]",
		"/MediaBox [0 0 3 5]",
		"/Width 4 /Height 2",
		"/Width 3 /Height 5",
		"%%EOF",
	} {
		if !strings.Contains(pdf, want) {
			t.Fatalf("expected PDF to contain %q\n%s", want, pdf)
		}
	}

	if pages := strings.Count(pdf, "/Type /Page "); pages != 2 {
		t.Fatalf("expected 2 page objects, got %d", pages)
	}
}

func TestConvertCompositesTransparencyOverWhite(t *testing.T) {
	dir := t.TempDir()
	img := image.NewNRGBA(image.Rect(0, 0, 2, 1))
	img.Set(0, 0, color.NRGBA{R: 0, G: 0, B: 0, A: 0})
	img.Set(1, 0, color.NRGBA{R: 0, G: 0, B: 255, A: 255})
	path := writePNG(t, dir, "alpha.png", img)

	var out bytes.Buffer

	if err := Convert(&out, []string{path}, Options{Page: Size{}}); err != nil {
		t.Fatalf("convert: %v", err)
	}

	streams := decodedStreams(t, out.Bytes())

	var pixels []byte

	for _, stream := range streams {
		if len(stream) == 2*1*3 {
			pixels = stream
		}
	}

	if pixels == nil {
		t.Fatal("no RGB image stream found")
	}

	want := []byte{255, 255, 255, 0, 0, 255}

	if !bytes.Equal(pixels, want) {
		t.Fatalf("pixels = %v, want %v", pixels, want)
	}
}

func TestConvertCentresImagesOnA4Pages(t *testing.T) {
	dir := t.TempDir()
	path := writePNG(t, dir, "wide.png", solidImage(4, 2, color.White))

	var out bytes.Buffer

	if err := Convert(&out, []string{path}, DefaultOptions()); err != nil {
		t.Fatalf("convert: %v", err)
	}

	pdf := out.String()

	if !strings.Contains(pdf, "/MediaBox [0 0 595.276 841.89]") {
		t.Fatalf("expected A4 media box\n%s", pdf)
	}

	values := contentMatrix(t, pdf)

	// Available area is 595.276-2*28.3465 by 841.89-2*28.3465. A 4x2 image is
	// width-constrained, so the scale is availableWidth/4.
	wantWidth := 595.276 - 2*28.3465
	wantHeight := wantWidth / 2
	wantX := (595.276 - wantWidth) / 2
	wantY := (841.89 - wantHeight) / 2

	for index, want := range []float64{wantWidth, wantHeight, wantX, wantY} {
		if diff := values[index] - want; diff > 0.01 || diff < -0.01 {
			t.Fatalf("matrix value %d = %f, want %f", index, values[index], want)
		}
	}
}

func TestConvertReportsUnreadableInput(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "broken.png")

	if err := os.WriteFile(path, []byte("not an image"), 0o644); err != nil {
		t.Fatal(err)
	}

	var out bytes.Buffer

	err := Convert(&out, []string{path}, DefaultOptions())

	if err == nil {
		t.Fatal("expected an error")
	}

	if !strings.Contains(err.Error(), path) {
		t.Fatalf("error %q should mention %q", err, path)
	}

	if out.Len() != 0 {
		t.Fatalf("expected no output, got %d bytes", out.Len())
	}
}

func TestConvertReportsMissingInput(t *testing.T) {
	var out bytes.Buffer

	err := Convert(&out, []string{filepath.Join(t.TempDir(), "missing.png")}, DefaultOptions())

	if err == nil {
		t.Fatal("expected an error")
	}

	if !os.IsNotExist(err) {
		t.Fatalf("expected a not-exist error, got %v", err)
	}
}

// decodedStreams returns every FlateDecode stream in the PDF, decompressed.
func decodedStreams(t *testing.T, pdf []byte) [][]byte {
	t.Helper()

	var streams [][]byte
	remaining := pdf

	for {
		start := bytes.Index(remaining, []byte("stream\n"))

		if start < 0 {
			return streams
		}

		remaining = remaining[start+len("stream\n"):]
		end := bytes.Index(remaining, []byte("\nendstream"))

		if end < 0 {
			t.Fatalf("unterminated stream in %s", pdf)
		}

		reader, err := zlib.NewReader(bytes.NewReader(remaining[:end]))

		if err != nil {
			// Content streams are not compressed.
			remaining = remaining[end+len("\nendstream"):]
			continue
		}

		decoded, err := io.ReadAll(reader)
		reader.Close()

		if err != nil {
			t.Fatalf("decompress stream: %v", err)
		}

		streams = append(streams, decoded)
		remaining = remaining[end+len("\nendstream"):]
	}
}

func contentMatrix(t *testing.T, content string) []float64 {
	t.Helper()

	match := regexp.MustCompile(`([-\d.]+) 0 0 ([-\d.]+) ([-\d.]+) ([-\d.]+) cm`).FindStringSubmatch(content)

	if match == nil {
		t.Fatalf("no placement matrix in content stream %q", content)
	}

	values := make([]float64, 0, 4)

	for _, raw := range match[1:] {
		value, err := strconv.ParseFloat(raw, 64)

		if err != nil {
			t.Fatalf("parse %q: %v", raw, err)
		}

		values = append(values, value)
	}

	return values
}
