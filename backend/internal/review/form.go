package review

import (
	"io"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/labs"
)

// Form parsing shared by the admin upload (POST /admin/templates/review) and the community upload
// (POST /labs/community/review).

func formStr(r *http.Request, k string) string { return strings.TrimSpace(r.FormValue(k)) }

// ParseForm reads the multipart submission: metadata (validated) and the files of field "files".
func ParseForm(r *http.Request) (Request, []File, error) {
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		return Request{}, nil, httpx.BadRequest("Se esperaba multipart/form-data (máximo 20 MB de archivos)")
	}
	var msgs []string
	req := Request{
		Name: formStr(r, "name"), DockerImage: formStr(r, "docker_image"), Difficulty: formStr(r, "difficulty"),
		MemoryLimit: formStr(r, "memory_limit"), Category: formStr(r, "category"),
		DeliveryMode: formStr(r, "delivery_mode"), Ports: formStr(r, "ports"), Flag: formStr(r, "flag"),
		Icon: formStr(r, "icon"),
	}
	if !labs.ValidIcon(req.Icon) {
		msgs = append(msgs, "icon must be one of the following values: "+strings.Join(labs.ChallengeIcons, ", "))
	}
	if v := formStr(r, "description"); v != "" {
		req.Description = &v
	}
	if v := formStr(r, "docker_context"); v != "" {
		req.DockerContext = &v
	}
	if req.Name == "" {
		msgs = append(msgs, "name should not be empty")
	}
	// Text that is not UTF-8 (e.g. a Windows client sending ANSI) would only fail when the template is
	// written, after the AI review: refuse it before.
	for _, k := range []string{"name", "description", "docker_image", "docker_context", "category", "memory_limit", "ports", "flag"} {
		if !utf8.ValidString(r.FormValue(k)) {
			msgs = append(msgs, k+" must be valid UTF-8 text")
		}
	}
	switch req.Difficulty {
	case "easy", "medium", "hard", "insane":
	default:
		msgs = append(msgs, "difficulty must be one of the following values: easy, medium, hard, insane")
	}
	// Required, no default: a crypto or forensics challenge is usually a download and needs no
	// Dockerfile; defaulting to "container" asked such uploads for a Dockerfile and docker_image.
	switch req.DeliveryMode {
	case "container", "download":
	case "":
		msgs = append(msgs, "delivery_mode is required: container (needs a Dockerfile and docker_image) or download (files only)")
	default:
		msgs = append(msgs, "delivery_mode must be container or download")
	}
	// The review worker rejects a container challenge without docker_image (checks.js), but only after
	// the AI review has run: refuse it here, before it costs a review and a daily upload.
	if req.DeliveryMode == "container" && req.DockerImage == "" {
		msgs = append(msgs, "docker_image should not be empty for a container challenge")
	}
	mt, err := strconv.Atoi(formStr(r, "max_time_minutes"))
	if err != nil || mt < 5 || mt > 480 {
		msgs = append(msgs, "max_time_minutes must be a number between 5 and 480")
	}
	req.MaxTimeMinutes = mt
	if v := formStr(r, "cpu_limit"); v != "" {
		c, err := strconv.ParseFloat(v, 64)
		if err != nil || c < 0.1 || c > 4 {
			msgs = append(msgs, "cpu_limit must be a number between 0.1 and 4")
		}
		req.CPULimit = c
	}
	if len(req.Flag) < 6 {
		msgs = append(msgs, "flag must be longer than or equal to 6 characters")
	}
	pts, err := strconv.Atoi(formStr(r, "points"))
	if err != nil || pts < 1 || pts > 10000 {
		msgs = append(msgs, "points must be a number between 1 and 10000")
	}
	req.Points = pts
	if len(msgs) > 0 {
		return req, nil, &httpx.Error{Status: 400, Message: msgs}
	}
	files, err := CollectFiles(r, "files")
	return req, files, err
}

// CollectFiles reads every file of a multipart field.
func CollectFiles(r *http.Request, field string) ([]File, error) {
	var files []File
	if r.MultipartForm == nil {
		return files, nil
	}
	for _, fh := range r.MultipartForm.File[field] {
		data, err := readFile(fh)
		if err != nil {
			return nil, err
		}
		files = append(files, File{Name: fh.Filename, MimeType: fh.Header.Get("Content-Type"), Data: data})
	}
	return files, nil
}

func readFile(h *multipart.FileHeader) ([]byte, error) {
	f, err := h.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(f)
}
