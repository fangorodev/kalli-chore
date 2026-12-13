// Command media-tools exposes the Kallichore media and file processing
// utilities behind a small, scriptable command-line interface.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/fangorodev/kalli-chore/packages/media-tools/internal/imagetopdf"
)

const (
	binaryName = "media-tools"
	version    = "0.1.0"

	exitSuccess = 0
	exitFailure = 1
	exitUsage   = 2
)

const rootUsage = `media-tools - media and file processing utilities

Usage:
  media-tools <command> [options]

Commands:
  image-to-pdf   Convert one or more images into a single PDF.
  help           Show this help.
  version        Print the media-tools version.

Run 'media-tools help image-to-pdf' for command options.
`

const imageToPDFUsage = `Convert one or more images into a single PDF.

Usage:
  media-tools image-to-pdf --output <file.pdf> [options] <image...>

Options:
  -o, --output <path>   Destination PDF path. Required.
      --page-size <size> a4 (default), letter, or image.
                         'image' sizes each page to its image at 72 DPI.
  -h, --help            Show this help.

Supported inputs: PNG, JPEG, and GIF. Each image becomes one page. With a
fixed page size, images are scaled to fit and centred with a 1cm margin.
`

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprint(stderr, rootUsage)
		return exitUsage
	}

	switch args[0] {
	case "help", "-h", "--help":
		if len(args) > 1 && args[1] == "image-to-pdf" {
			fmt.Fprint(stdout, imageToPDFUsage)
			return exitSuccess
		}

		fmt.Fprint(stdout, rootUsage)
		return exitSuccess
	case "version", "-v", "--version":
		fmt.Fprintf(stdout, "%s %s\n", binaryName, version)
		return exitSuccess
	case "image-to-pdf":
		return runImageToPDF(args[1:], stdout, stderr)
	default:
		fmt.Fprintf(stderr, "unknown command: %s\n\n%s", args[0], rootUsage)
		return exitUsage
	}
}

type imageToPDFFlags struct {
	output   string
	pageSize string
	inputs   []string
	help     bool
}

func runImageToPDF(args []string, stdout, stderr io.Writer) int {
	flags, err := parseImageToPDFFlags(args)
	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", binaryName, err)
		fmt.Fprint(stderr, "Run 'media-tools help image-to-pdf' for usage.\n")
		return exitUsage
	}

	if flags.help {
		fmt.Fprint(stdout, imageToPDFUsage)
		return exitSuccess
	}

	options, err := imageToPDFOptions(flags.pageSize)
	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", binaryName, err)
		return exitUsage
	}

	if flags.output == "" {
		fmt.Fprintf(stderr, "%s: missing required option: --output\n", binaryName)
		fmt.Fprint(stderr, "Run 'media-tools help image-to-pdf' for usage.\n")
		return exitUsage
	}

	if len(flags.inputs) == 0 {
		fmt.Fprintf(stderr, "%s: missing input images\n", binaryName)
		fmt.Fprint(stderr, "Run 'media-tools help image-to-pdf' for usage.\n")
		return exitUsage
	}

	file, err := os.Create(flags.output)
	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", binaryName, err)
		return exitFailure
	}

	err = imagetopdf.Convert(file, flags.inputs, options)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}

	if err != nil {
		// Do not leave a partially written PDF behind.
		_ = os.Remove(flags.output)
		fmt.Fprintf(stderr, "%s: %v\n", binaryName, err)
		return exitFailure
	}

	fmt.Fprintf(stdout, "Wrote %s\n", flags.output)
	return exitSuccess
}

func imageToPDFOptions(pageSize string) (imagetopdf.Options, error) {
	options := imagetopdf.DefaultOptions()

	switch strings.ToLower(pageSize) {
	case "", "a4":
	case "letter":
		options.Page = imagetopdf.Letter
	case "image":
		options.Page = imagetopdf.Size{}
	default:
		return options, fmt.Errorf("invalid --page-size: %s (expected a4, letter, or image)", pageSize)
	}

	return options, nil
}

func parseImageToPDFFlags(args []string) (imageToPDFFlags, error) {
	var flags imageToPDFFlags
	endOfFlags := false

	for index := 0; index < len(args); index++ {
		arg := args[index]

		if endOfFlags || arg == "-" || !strings.HasPrefix(arg, "-") {
			flags.inputs = append(flags.inputs, arg)
			continue
		}

		switch {
		case arg == "--":
			endOfFlags = true
		case arg == "-h" || arg == "--help":
			flags.help = true
			return flags, nil
		case arg == "-o" || arg == "--output":
			value, next, err := optionValue(arg, args, index)
			if err != nil {
				return flags, err
			}

			flags.output = value
			index = next
		case strings.HasPrefix(arg, "--output="):
			flags.output = strings.TrimPrefix(arg, "--output=")
		case strings.HasPrefix(arg, "-o="):
			flags.output = strings.TrimPrefix(arg, "-o=")
		case arg == "--page-size":
			value, next, err := optionValue(arg, args, index)
			if err != nil {
				return flags, err
			}

			flags.pageSize = value
			index = next
		case strings.HasPrefix(arg, "--page-size="):
			flags.pageSize = strings.TrimPrefix(arg, "--page-size=")
		default:
			return flags, fmt.Errorf("unknown option: %s", arg)
		}
	}

	return flags, nil
}

func optionValue(name string, args []string, index int) (string, int, error) {
	if index+1 >= len(args) {
		return "", index, errors.New(name + " requires a value")
	}

	return args[index+1], index + 1, nil
}
