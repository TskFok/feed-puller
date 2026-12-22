package store

import (
	"context"
	"regexp"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestPendingDownloads_NewItemsFirstThenDueRetries(t *testing.T) {
	t.Parallel()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	mock.ExpectQuery(`(?s)`+regexp.QuoteMeta(`i.download_status IN ('pending', 'preview')`)+`.*`+
		regexp.QuoteMeta(`i.download_status = 'failed' AND (i.download_failures = 0 OR i.next_retry_at <= ?)`)+`.*`+
		regexp.QuoteMeta(`ORDER BY i.download_status = 'failed' ASC, i.id ASC LIMIT ?`)).
		WithArgs(sqlmock.AnyArg(), 50).
		WillReturnRows(sqlmock.NewRows([]string{"id", "subscription_id", "url", "dir", "status"}).
			AddRow(int64(1), int64(9), "http://d/a.mp4", "/downloads", "preview"))

	got, err := New(db).PendingDownloads(context.Background(), 50)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].ItemID != 1 || got[0].Status != "preview" {
		t.Fatalf("unexpected pending items: %+v", got)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
