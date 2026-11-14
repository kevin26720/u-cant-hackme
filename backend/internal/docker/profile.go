package docker

import (
	"fmt"
	"path"
	"slices"
	"strings"
)

// Security profiles for lab containers. Every profile drops all capabilities except
// NET_BIND_SERVICE (plus allowlisted exceptions), forbids privilege escalation unless the
// template opts out, is never privileged, has no host ports or mounts, and gets no swap
// beyond its memory limit.
const (
	// ProfileStandard keeps a writable root filesystem (labs that write at runtime).
	ProfileStandard = "standard"
	// ProfileStrict adds a read-only root filesystem with tmpfs on /tmp, /run and /var/tmp
	// and a lower PID limit. Mandatory for shared labs: one container serves many users.
	ProfileStrict = "strict"
)

// AllowedCaps are the only capabilities a template may add. Everything else (SYS_ADMIN,
// NET_ADMIN, NET_RAW, SYS_PTRACE, SYS_MODULE, ...) would let a player attack the host, the
// lab network or other containers, so it is rejected wherever it comes from.
var AllowedCaps = []string{
	"AUDIT_WRITE", "CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL",
	"NET_BIND_SERVICE", "SETGID", "SETUID", "SYS_CHROOT",
}

// NormalizeCap turns " cap_setuid" into "SETUID" (the form Docker accepts in CapAdd).
func NormalizeCap(c string) string {
	c = strings.ToUpper(strings.TrimSpace(c))
	return strings.TrimPrefix(c, "CAP_")
}

// NormalizeCaps normalises, drops empties and de-duplicates (sorted).
func NormalizeCaps(caps []string) []string {
	out := []string{}
	for _, c := range caps {
		if c = NormalizeCap(c); c != "" && !slices.Contains(out, c) {
			out = append(out, c)
		}
	}
	slices.Sort(out)
	return out
}

// ValidateCaps reports the first capability that is not in AllowedCaps.
func ValidateCaps(caps []string) error {
	for _, c := range caps {
		if n := NormalizeCap(c); n != "" && !slices.Contains(AllowedCaps, n) {
			return fmt.Errorf("capability %q is not allowed for lab containers (allowed: %s)", c, strings.Join(AllowedCaps, ", "))
		}
	}
	return nil
}

// ValidateProfile accepts "", "standard" and "strict".
func ValidateProfile(p string) error {
	switch p {
	case "", ProfileStandard, ProfileStrict:
		return nil
	}
	return fmt.Errorf("unknown security profile %q (use %q or %q)", p, ProfileStandard, ProfileStrict)
}

// A tmpfs may not replace a system directory (it would hide the binaries and libraries the
// lab needs) nor sit on the kernel interfaces.
var (
	forbiddenTmpfs     = []string{"/", "/etc", "/bin", "/sbin", "/usr", "/lib", "/lib64", "/root", "/home", "/var"}
	forbiddenTmpfsTree = []string{"/proc", "/sys", "/dev"}
)

// ValidateTmpfsPath accepts a clean absolute path that is not a system directory.
// The characters that separate Docker mount options (',' ':') are rejected.
func ValidateTmpfsPath(p string) error {
	if p == "" || !strings.HasPrefix(p, "/") || path.Clean(p) != p || strings.ContainsAny(p, ",: \t") {
		return fmt.Errorf("tmpfs path %q must be a clean absolute path", p)
	}
	if slices.Contains(forbiddenTmpfs, p) {
		return fmt.Errorf("tmpfs path %q is not allowed", p)
	}
	for _, f := range forbiddenTmpfsTree {
		if p == f || strings.HasPrefix(p, f+"/") {
			return fmt.Errorf("tmpfs path %q is not allowed", p)
		}
	}
	return nil
}
