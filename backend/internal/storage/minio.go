// Package storage wraps MinIO for challenge artifact storage.
package storage

import (
	"bytes"
	"context"
	"io"
	"strings"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/models"
)

type File struct {
	Name        string
	ContentType string
	Data        []byte
}

type Minio struct {
	client *minio.Client
	bucket string
}

func New(cfg *config.Config) (*Minio, error) {
	c, err := minio.New(cfg.MinioEndpoint+":"+cfg.MinioPort, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.MinioUser, cfg.MinioPassword, ""),
		Secure: cfg.MinioUseSSL,
	})
	if err != nil {
		return nil, err
	}
	return &Minio{client: c, bucket: cfg.MinioBucket}, nil
}

// EnsureBucket creates the bucket when missing.
func (m *Minio) EnsureBucket(ctx context.Context) error {
	ok, err := m.client.BucketExists(ctx, m.bucket)
	if err != nil {
		return err
	}
	if !ok {
		return m.client.MakeBucket(ctx, m.bucket, minio.MakeBucketOptions{})
	}
	return nil
}

func (m *Minio) PutChallenge(ctx context.Context, prefix string, files []File) ([]models.ArtifactItem, error) {
	manifest := make([]models.ArtifactItem, 0, len(files))
	for _, f := range files {
		name := strings.ReplaceAll(f.Name, "\\", "/")
		ct := f.ContentType
		if ct == "" {
			ct = "application/octet-stream"
		}
		_, err := m.client.PutObject(ctx, m.bucket, prefix+"/"+name, bytes.NewReader(f.Data), int64(len(f.Data)),
			minio.PutObjectOptions{ContentType: ct})
		if err != nil {
			return nil, err
		}
		manifest = append(manifest, models.ArtifactItem{Name: name, Size: int64(len(f.Data)), ContentType: ct})
	}
	return manifest, nil
}

func (m *Minio) GetObject(ctx context.Context, prefix, name string) ([]byte, error) {
	return m.Get(ctx, prefix+"/"+name)
}

// Get returns the object stored at key.
func (m *Minio) Get(ctx context.Context, key string) ([]byte, error) {
	obj, err := m.client.GetObject(ctx, m.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	defer obj.Close()
	return io.ReadAll(obj)
}

// Put stores data at key with optional user metadata (sent as X-Amz-Meta-<name>).
func (m *Minio) Put(ctx context.Context, key string, data []byte, contentType string, meta map[string]string) error {
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	_, err := m.client.PutObject(ctx, m.bucket, key, bytes.NewReader(data), int64(len(data)),
		minio.PutObjectOptions{ContentType: contentType, UserMetadata: meta})
	return err
}

// Stat returns the user metadata of the object at key (keys in lower case, without the
// X-Amz-Meta- prefix).
func (m *Minio) Stat(ctx context.Context, key string) (map[string]string, error) {
	info, err := m.client.StatObject(ctx, m.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for k, v := range info.UserMetadata {
		out[strings.ToLower(k)] = v
	}
	return out, nil
}

// List returns the keys under prefix. Not recursive: the "directories" right below prefix are
// returned once each, with a trailing "/".
func (m *Minio) List(ctx context.Context, prefix string, recursive bool) ([]string, error) {
	var keys []string
	for o := range m.client.ListObjects(ctx, m.bucket, minio.ListObjectsOptions{Prefix: prefix, Recursive: recursive}) {
		if o.Err != nil {
			return nil, o.Err
		}
		keys = append(keys, o.Key)
	}
	return keys, nil
}

// Remove deletes the object at key; a missing object is not an error.
func (m *Minio) Remove(ctx context.Context, key string) error {
	return m.client.RemoveObject(ctx, m.bucket, key, minio.RemoveObjectOptions{})
}

// IsNotFound reports whether err means that the object (or bucket) does not exist.
func IsNotFound(err error) bool {
	if err == nil {
		return false
	}
	switch minio.ToErrorResponse(err).Code {
	case "NoSuchKey", "NoSuchBucket", "NotFound":
		return true
	}
	return false
}
