package review

import "testing"

func TestReadsCTFFlag(t *testing.T) {
	if !readsCTFFlag([]File{{Name: "Dockerfile", Data: []byte("FROM x")}, {Name: "app.py", Data: []byte(`FLAG = os.environ["CTF_FLAG"]`)}}) {
		t.Error("a file reading CTF_FLAG makes the upload dynamic")
	}
	if readsCTFFlag([]File{{Name: "app.py", Data: []byte(`FLAG = "CTF{static}"`)}}) {
		t.Error("an upload that never reads CTF_FLAG stays static")
	}
}
