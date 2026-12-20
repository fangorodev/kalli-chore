// Package instagram parses and canonicalizes Instagram reel URLs.
package instagram

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// ErrUnsupported marks URLs that are not supported Instagram reel/post links.
var ErrUnsupported = errors.New("unsupported URL")

// Reel is a canonical Instagram reel reference.
type Reel struct {
	// ID is the Instagram shortcode for the reel or post.
	ID string
	// URL is the canonical https://www.instagram.com/reel/<id>/ URL.
	URL string
}

// ParseReel validates an Instagram reel URL and returns its canonical form.
//
// Supported hosts are instagram.com, www.instagram.com, and m.instagram.com.
// Supported path prefixes are /reel/, /reels/, and /p/. Query parameters,
// fragments, and other tracking data are stripped. All supported paths are
// canonicalized to https://www.instagram.com/reel/<id>/.
func ParseReel(input string) (Reel, error) {
	raw := strings.TrimSpace(input)

	if raw == "" {
		return Reel{}, fmt.Errorf("%w: empty URL", ErrUnsupported)
	}

	// Accept bare instagram.com/... inputs as well as full URLs.
	if !strings.Contains(raw, "://") {
		raw = "https://" + raw
	}

	parsed, err := url.Parse(raw)

	if err != nil {
		return Reel{}, fmt.Errorf("%w: %s", ErrUnsupported, input)
	}

	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return Reel{}, fmt.Errorf("%w: %s", ErrUnsupported, input)
	}

	if parsed.User != nil || parsed.Port() != "" {
		return Reel{}, fmt.Errorf("%w: %s", ErrUnsupported, input)
	}

	host := strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))

	switch host {
	case "instagram.com", "www.instagram.com", "m.instagram.com":
	default:
		return Reel{}, fmt.Errorf("%w: %s", ErrUnsupported, input)
	}

	segments := splitPath(parsed.Path)

	if len(segments) != 2 {
		return Reel{}, fmt.Errorf("%w: %s", ErrUnsupported, input)
	}

	kind := strings.ToLower(segments[0])

	switch kind {
	case "reel", "reels", "p":
	default:
		return Reel{}, fmt.Errorf("%w: %s", ErrUnsupported, input)
	}

	id := segments[1]

	if !validShortcode(id) {
		return Reel{}, fmt.Errorf("%w: %s", ErrUnsupported, input)
	}

	return Reel{
		ID:  id,
		URL: "https://www.instagram.com/reel/" + id + "/",
	}, nil
}

func splitPath(path string) []string {
	trimmed := strings.Trim(path, "/")

	if trimmed == "" {
		return nil
	}

	return strings.Split(trimmed, "/")
}

func validShortcode(value string) bool {
	if value == "" {
		return false
	}

	for _, character := range value {
		switch {
		case character >= 'a' && character <= 'z':
		case character >= 'A' && character <= 'Z':
		case character >= '0' && character <= '9':
		case character == '-' || character == '_':
		default:
			return false
		}
	}

	return true
}
