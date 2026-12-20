package instagram

import (
	"errors"
	"testing"
)

func TestParseReelCanonicalizesSupportedURLs(t *testing.T) {
	tests := []struct {
		name  string
		input string
		id    string
	}{
		{
			name:  "canonical reel",
			input: "https://www.instagram.com/reel/AbC_123-xyz/",
			id:    "AbC_123-xyz",
		},
		{
			name:  "mobile reels with tracking params",
			input: "https://m.instagram.com/reels/AbC_123-xyz/?igsh=abc&utm_source=ig_web_copy_link#fragment",
			id:    "AbC_123-xyz",
		},
		{
			name:  "bare host post",
			input: "instagram.com/p/Post-42/?utm_medium=social",
			id:    "Post-42",
		},
		{
			name:  "http reel without trailing slash",
			input: "http://www.instagram.com/reel/Reel42",
			id:    "Reel42",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			reel, err := ParseReel(test.input)

			if err != nil {
				t.Fatalf("ParseReel(%q) error = %v", test.input, err)
			}

			if reel.ID != test.id {
				t.Fatalf("ID = %q, want %q", reel.ID, test.id)
			}

			wantURL := "https://www.instagram.com/reel/" + test.id + "/"

			if reel.URL != wantURL {
				t.Fatalf("URL = %q, want %q", reel.URL, wantURL)
			}
		})
	}
}

func TestParseReelRejectsUnsupportedURLs(t *testing.T) {
	inputs := []string{
		"",
		"https://example.com/reel/abc/",
		"https://instagram.com.evil.example/reel/abc/",
		"https://www.instagram.com/stories/abc/",
		"https://www.instagram.com/reel/",
		"https://www.instagram.com/p/abc/extra/",
		"ftp://www.instagram.com/reel/abc/",
		"https://www.instagram.com/reel/abc%20def/",
	}

	for _, input := range inputs {
		reel, err := ParseReel(input)

		if err == nil {
			t.Fatalf("ParseReel(%q) = %+v, want error", input, reel)
		}

		if !errors.Is(err, ErrUnsupported) {
			t.Fatalf("ParseReel(%q) error = %v, want ErrUnsupported", input, err)
		}
	}
}
