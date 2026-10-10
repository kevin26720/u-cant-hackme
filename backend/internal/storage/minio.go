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
	obj, err := m.client.GetObject(ctx, m.bucket, prefix+"/"+name, minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	defer obj.Close()
	return io.ReadAll(obj)
}
