package tickets

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func newTicket(t *testing.T, s *Service, user string) Mine {
	t.Helper()
	m, err := s.Create(context.Background(), user, CreateInput{
		Module: "ranking", Category: "puntos", Subject: "Mis puntos no coinciden",
		Description: "Resolví un reto ayer y el ranking sigue mostrando el mismo puntaje.",
	})
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func status(err error) int {
	if he, ok := err.(*httpx.Error); ok {
		return he.Status
	}
	return 0
}

func TestCreateValidatesAndLimitsReports(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)

	bad := []CreateInput{
		{Module: "nope", Category: "x", Subject: "Asunto válido", Description: strings.Repeat("a", 30)},
		{Module: "ranking", Category: "x", Subject: "  ab  ", Description: strings.Repeat("a", 30)},
		{Module: "ranking", Category: "x", Subject: "Asunto válido", Description: "corta"},
		{Module: "ranking", Category: "x", Subject: "Asunto válido", Description: strings.Repeat("a", 1001)},
	}
	for i, in := range bad {
		if _, err := s.Create(ctx, user, in); status(err) != http.StatusBadRequest {
			t.Fatalf("case %d: want 400, got %v", i, err)
		}
	}
	for i := 0; i < MaxReports; i++ {
		m := newTicket(t, s, user)
		if m.Status != StatusOpen || m.Number == 0 {
			t.Fatalf("a new ticket is open and numbered: %+v", m)
		}
	}
	if _, err := s.Create(ctx, user, CreateInput{Module: "ranking", Category: "x", Subject: "Asunto válido", Description: strings.Repeat("a", 30)}); status(err) != http.StatusTooManyRequests {
		t.Fatalf("the fourth report in the window must be a 429, got %v", err)
	}
	other := testutil.User(t, conn, "user", true, 0)
	newTicket(t, s, other) // another player is not limited
}

func TestDeskFlowPriorityAssignRepliesAndPrivateNotes(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	player := testutil.User(t, conn, "user", true, 0)
	a1 := testutil.User(t, conn, "admin", true, 0)
	a2 := testutil.User(t, conn, "admin", true, 0)
	tk := newTicket(t, s, player)

	if err := s.SetPriority(ctx, tk.ID, "urgente"); status(err) != http.StatusBadRequest {
		t.Fatalf("invalid priority must be a 400, got %v", err)
	}
	if err := s.SetPriority(ctx, tk.ID, "alta"); err != nil {
		t.Fatal(err)
	}
	if err := s.Assign(ctx, tk.ID, player); status(err) != http.StatusBadRequest {
		t.Fatalf("assigning to a non-admin must be a 400, got %v", err)
	}
	if err := s.Assign(ctx, tk.ID, a2); err != nil {
		t.Fatal(err)
	}

	msg, err := s.Reply(ctx, tk.ID, a1, "Revisamos tu caso, danos un momento.", nil)
	if err != nil || msg.Body == "" {
		t.Fatalf("reply: %+v %v", msg, err)
	}
	if _, err := s.Reply(ctx, tk.ID, a1, "   ", nil); status(err) != http.StatusBadRequest {
		t.Fatalf("an empty reply must be a 400, got %v", err)
	}
	if _, err := s.Reply(ctx, tk.ID, a1, "con imagen", []byte("no es una imagen")); status(err) != http.StatusBadRequest {
		t.Fatalf("a non-image attachment must be a 400, got %v", err)
	}
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89")
	withImg, err := s.Reply(ctx, tk.ID, a1, "Mira esta captura.", png)
	if err != nil || !withImg.HasImage {
		t.Fatalf("reply with picture: %+v %v", withImg, err)
	}
	if mime, data, err := s.Image(ctx, tk.ID, withImg.ID); err != nil || mime != "image/png" || len(data) != len(png) {
		t.Fatalf("image: %q %d %v", mime, len(data), err)
	}

	if _, err := s.AddNote(ctx, tk.ID, a1, "Parece un problema de caché del ranking."); err != nil {
		t.Fatal(err)
	}
	d, err := s.Get(ctx, tk.ID)
	if err != nil {
		t.Fatal(err)
	}
	if d.Priority != "alta" || d.AssigneeID == nil || *d.AssigneeID != a2 || len(d.Messages) != 2 || len(d.Notes) != 1 || d.NotesCount != 1 || d.RequesterTickets != 1 {
		t.Fatalf("detail: %+v", d)
	}

	// The player sees the answers and never the notes.
	mine, err := s.MineGet(ctx, tk.ID, player)
	if err != nil || len(mine.Replies) != 2 {
		t.Fatalf("player view: %+v %v", mine, err)
	}
	if _, err := s.MineGet(ctx, tk.ID, a1); status(err) != http.StatusNotFound {
		t.Fatalf("someone else's ticket must be a 404, got %v", err)
	}

	// Closing blocks replies until the ticket is reopened.
	if err := s.SetStatus(ctx, tk.ID, StatusClosed); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Reply(ctx, tk.ID, a1, "otra respuesta", nil); status(err) != http.StatusBadRequest {
		t.Fatalf("replying to a closed ticket must be a 400, got %v", err)
	}
	if err := s.SetStatus(ctx, tk.ID, StatusOpen); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Reply(ctx, tk.ID, a1, "ya reabierto", nil); err != nil {
		t.Fatal(err)
	}
	list, err := s.List(ctx)
	if err != nil || len(list) == 0 {
		t.Fatalf("list: %d %v", len(list), err)
	}
}

func TestNewTicketsAreAssignedToAnActiveAdminNeverTheRequester(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	testutil.User(t, conn, "admin", true, 0)     // there is at least one active admin
	testutil.User(t, conn, "moderador", true, 0) // a moderador is staff too (Phase 13C)
	inactive := testutil.User(t, conn, "admin", false, 0)
	player := testutil.User(t, conn, "user", true, 0)
	adminRequester := testutil.User(t, conn, "admin", true, 0)

	for _, requester := range []string{player, adminRequester} {
		for i := 0; i < 15; i++ {
			m := newTicket(t, s, requester)
			var row struct {
				ID     *string `db:"id"`
				Role   *string `db:"role"`
				Active *bool   `db:"is_active"`
			}
			if err := conn.GetContext(ctx, &row, `SELECT u.id::text AS id, u.role::text AS role, u.is_active
				FROM tickets t LEFT JOIN users u ON u.id = t.assigned_to WHERE t.id::text = $1`, m.ID); err != nil {
				t.Fatal(err)
			}
			if row.ID == nil || (*row.Role != "admin" && *row.Role != "moderador") || !*row.Active {
				t.Fatalf("a ticket must go to an active moderador or admin, got %+v", row)
			}
			if *row.ID == inactive || *row.ID == requester {
				t.Fatalf("assigned to an inactive admin or to the requester: %s", *row.ID)
			}
			conn.Exec(`DELETE FROM tickets WHERE id::text = $1`, m.ID) // keep the rate limit out of the way
		}
	}
}

func TestPlayerUnreadAnswersAndSeenState(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	player := testutil.User(t, conn, "user", true, 0)
	admin := testutil.User(t, conn, "admin", true, 0)
	other := testutil.User(t, conn, "user", true, 0)
	tk := newTicket(t, s, player)

	if n, _ := s.Unread(ctx, player); n != 0 {
		t.Fatalf("no answers yet: %d", n)
	}
	if _, err := s.Reply(ctx, tk.ID, admin, "Ya lo revisamos.", nil); err != nil {
		t.Fatal(err)
	}
	if n, err := s.Unread(ctx, player); err != nil || n != 1 {
		t.Fatalf("one ticket with an unread answer, got %d %v", n, err)
	}
	if n, _ := s.Unread(ctx, other); n != 0 {
		t.Fatalf("other players are not affected: %d", n)
	}
	list, _ := s.MineList(ctx, player)
	if len(list) != 1 || !list[0].Unread || list[0].ReplyCount != 1 {
		t.Fatalf("list must say unread with 1 answer: %+v", list)
	}
	if err := s.MarkSeen(ctx, tk.ID, other); status(err) != http.StatusNotFound {
		t.Fatalf("someone else's ticket must be a 404, got %v", err)
	}
	if err := s.MarkSeen(ctx, tk.ID, player); err != nil {
		t.Fatal(err)
	}
	if n, _ := s.Unread(ctx, player); n != 0 {
		t.Fatalf("seen answers are not unread: %d", n)
	}
	time.Sleep(20 * time.Millisecond)
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89")
	m, err := s.Reply(ctx, tk.ID, admin, "Mira esto.", png)
	if err != nil {
		t.Fatal(err)
	}
	if n, _ := s.Unread(ctx, player); n != 1 {
		t.Fatalf("a newer answer is unread again: %d", n)
	}
	if _, data, err := s.MineImage(ctx, tk.ID, m.ID, player); err != nil || len(data) == 0 {
		t.Fatalf("the player sees the picture of their own ticket: %v", err)
	}
	if _, _, err := s.MineImage(ctx, tk.ID, m.ID, other); status(err) != http.StatusNotFound {
		t.Fatalf("not someone else's picture, got %v", err)
	}
}
