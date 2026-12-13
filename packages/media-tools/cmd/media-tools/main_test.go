package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeTestImage(t *testing.T, dir, name string, width, height int) string {
	t.Helper()

	img := image.NewNRGBA(image.Rect(0, 0, width, height))

	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.Set(x, y, color.NRGBA{R: 200, G: 100, B: 50, A: 255})
		}
	}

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

func TestRunWithoutCommandPrintsUsage(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run(nil, &stdout, &stderr); code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "Usage:") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunHelp(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run([]string{"help"}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, want %d", code, exitSuccess)
	}

	if !strings.Contains(stdout.String(), "image-to-pdf") {
		t.Fatalf("stdout = %q", stdout.String())
	}

	stdout.Reset()

	if code := run([]string{"help", "image-to-pdf"}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, want %d", code, exitSuccess)
	}

	if !strings.Contains(stdout.String(), "--page-size") {
		t.Fatalf("stdout = %q", stdout.String())
	}
}

func TestRunVersion(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run([]string{"--version"}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, want %d", code, exitSuccess)
	}

	want := binaryName + " " + version + "\n"

	if stdout.String() != want {
		t.Fatalf("stdout = %q, want %q", stdout.String(), want)
	}
}

func TestRunUnknownCommand(t *testing.T) {
	var stdout, stderr bytes.Buffer

	if code := run([]string{"nope"}, &stdout, &stderr); code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "unknown command: nope") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunImageToPDFWritesPDF(t *testing.T) {
	dir := t.TempDir()
	first := writeTestImage(t, dir, "first.png", 4, 3)
	second := writeTestImage(t, dir, "second.png", 2, 5)
	output := filepath.Join(dir, "out.pdf")

	var stdout, stderr bytes.Buffer

	// Flags may appear before or after positional arguments.
	args := []string{"image-to-pdf", first, "--output", output, second}

	if code := run(args, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, stderr = %q", code, stderr.String())
	}

	if stdout.String() != "Wrote "+output+"\n" {
		t.Fatalf("stdout = %q", stdout.String())
	}

	pdf, err := os.ReadFile(output)

	if err != nil {
		t.Fatalf("read output: %v", err)
	}

	if !bytes.HasPrefix(pdf, []byte("%PDF-1.7")) {
		t.Fatalf("output is not a PDF: %q", pdf[:min(len(pdf), 16)])
	}

	if !bytes.HasSuffix(bytes.TrimSpace(pdf), []byte("%%EOF")) {
		t.Fatal("output does not end with a PDF trailer")
	}

	if pages := strings.Count(string(pdf), "/Type /Page "); pages != 2 {
		t.Fatalf("expected 2 pages, got %d", pages)
	}
}

func TestRunImageToPDFSupportsImageSizedPages(t *testing.T) {
	dir := t.TempDir()
	input := writeTestImage(t, dir, "wide.png", 6, 4)
	output := filepath.Join(dir, "out.pdf")

	var stdout, stderr bytes.Buffer

	if code := run([]string{"image-to-pdf", "--page-size=image", "--output", output, input}, &stdout, &stderr); code != exitSuccess {
		t.Fatalf("exit code = %d, stderr = %q", code, stderr.String())
	}

	pdf, err := os.ReadFile(output)

	if err != nil {
		t.Fatalf("read output: %v", err)
	}

	if !strings.Contains(string(pdf), "/MediaBox [0 0 6 4]") {
		t.Fatalf("expected image-sized media box in %s", pdf)
	}
}

func TestRunImageToPDFRequiresOutput(t *testing.T) {
	dir := t.TempDir()
	input := writeTestImage(t, dir, "in.png", 2, 2)

	var stdout, stderr bytes.Buffer

	if code := run([]string{"image-to-pdf", input}, &stdout, &stderr); code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "missing required option: --output") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunImageToPDFRequiresInputs(t *testing.T) {
	output := filepath.Join(t.TempDir(), "out.pdf")

	var stdout, stderr bytes.Buffer

	if code := run([]string{"image-to-pdf", "-o", output}, &stdout, &stderr); code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "missing input images") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunImageToPDFRejectsUnknownOption(t *testing.T) {
	var stdout, stderr bytes.Buffer

	code := run([]string{"image-to-pdf", "--nope", "a.png"}, &stdout, &stderr)

	if code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "unknown option: --nope") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunImageToPDFRejectsInvalidPageSize(t *testing.T) {
	dir := t.TempDir()
	input := writeTestImage(t, dir, "in.png", 2, 2)

	var stdout, stderr bytes.Buffer

	code := run([]string{"image-to-pdf", "--page-size", "a5", input}, &stdout, &stderr)

	if code != exitUsage {
		t.Fatalf("exit code = %d, want %d", code, exitUsage)
	}

	if !strings.Contains(stderr.String(), "invalid --page-size: a5") {
		t.Fatalf("stderr = %q", stderr.String())
	}
}

func TestRunImageToPDFRemovesOutputOnFailure(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "broken.png")

	if err := os.WriteFile(input, []byte("not an image"), 0o644); err != nil {
		t.Fatal(err)
	}

	output := filepath.Join(dir, "out.pdf")

	var stdout, stderr bytes.Buffer

	if code := run([]string{"image-to-pdf", "-o", output, input}, &stdout, &stderr); code != exitFailure {
		t.Fatalf("exit code = %d, want %d", code, exitFailure)
	}

	if !strings.Contains(stderr.String(), input) {
		t.Fatalf("stderr = %q", stderr.String())
	}

	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("expected %s to be removed, got %v", output, err)
	}
}
