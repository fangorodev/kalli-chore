# Media Tools

Media and file processing utilities, implemented in Python or Go.

The first utility is `image-to-pdf`, a dependency-free Go binary that combines raster images into a single PDF. The package intentionally publishes a small, explicit contract so the TypeScript CLI (and any other caller) can drive it without knowing the implementation language.

## Building and testing

```bash
pnpm nx build media-tools
pnpm nx test media-tools
```

`pnpm nx build media-tools` writes the binary to `packages/media-tools/dist/media-tools`.

## CLI contract

```text
media-tools <command> [options]

Commands:
  image-to-pdf   Convert one or more images into a single PDF.
  help           Show this help.
  version        Print the media-tools version.
```

### `image-to-pdf`

```text
media-tools image-to-pdf --output <file.pdf> [options] <image...>

Options:
  -o, --output <path>    Destination PDF path. Required.
      --page-size <size> a4 (default), letter, or image.
  -h, --help             Show command help.
```

Behavior:

- Each input image becomes one page, in the order given.
- Supported formats are PNG, JPEG, and GIF (first frame). Unsupported or unreadable files fail the whole conversion.
- Transparent pixels are composited over white.
- `--page-size a4` (default) and `--page-size letter` fit and centre each image on the page with a 1cm margin, preserving aspect ratio.
- `--page-size image` sizes each page to its image at 72 DPI (one pixel per PDF point).
- Images are re-encoded as Flate-compressed RGB; output is deterministic for identical input.
- EXIF orientation is not applied, so rotated JPEGs are embedded as stored.

Output contract, which the CLI adapter relies on:

- Success: exit code `0`; a single line `Wrote <output path>` on stdout.
- Usage errors (missing `--output`, no inputs, unknown option or page size): exit code `2`; message on stderr; no file is created.
- Conversion errors (unreadable image, write failure): exit code `1`; message on stderr; any partial output file is removed.
- `--help` and `version` exit `0` and write to stdout; the top-level command with no arguments prints usage to stderr and exits `2`.

## Library contract

The Go library lives in `internal/imagetopdf` and is what the CLI wraps:

```go
options := imagetopdf.DefaultOptions() // A4, 1cm margin
err := imagetopdf.Convert(writer, []string{"a.png", "b.jpg"}, options)
```

- `Convert(w io.Writer, paths []string, opts Options) error` streams a PDF to `w`.
- `Options.Page` selects a fixed page size; a zero `Size` makes each page match its image at 72 DPI.
- `Options.Margin` is the fixed-page margin in points and is ignored for image-sized pages.
- `ErrNoImages` is returned when `paths` is empty. Input errors wrap the offending path.
- `A4` and `Letter` are exported page sizes.

## Cross-package invocation

Consumers locate the binary through `KALLICHORE_MEDIA_TOOLS_BIN`. When it is unset, `@kallichore/cli-client` falls back to the sibling workspace build at `packages/media-tools/dist/media-tools` and then to `media-tools` on `PATH`. Keep the CLI surface above stable when changing the implementation.
