package store

import (
	"context"
	"regexp"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestNextDownloadRetryAt(t *testing.T) {
	t.Parallel()
	at := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for failures, delay := range map[int]time.Duration{1: 5 * time.Minute, 2: 30 * time.Minute, 3: 2 * time.Hour} {
		got := nextDownloadRetryAt(at, failures)
		if got == nil || !got.Equal(at.Add(delay)) {
			t.Fatalf("failures=%d got=%v want=%v", failures, got, at.Add(delay))
		}
	}
	for _, failures := range []int{0, 4, 9} {
		if got := nextDownloadRetryAt(at, failures); got != nil {
			t.Fatalf("failures=%d should not retry, got %v", failures, got)
		}
	}
}

func TestFailDownloadTaskFromAria2(t *testing.T) {
	cases := []struct {
		name          string
		closed        int64
		latestTask    int64
		priorFailures int
		applied       bool
		exhausted     bool
	}{
		{name: "首次失败安排重试", closed: 1, latestTask: 11, applied: true},
		{name: "重试用尽", closed: 1, latestTask: 11, priorFailures: 3, applied: true, exhausted: true},
		{name: "任务已被其他流程处理", closed: 0},
		{name: "条目已有更新的任务", closed: 1, latestTask: 12},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db, mock, err := sqlmock.New()
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			mock.ExpectBegin()
			mock.ExpectExec(regexp.QuoteMeta(`WHERE id = ? AND status = 'submitted'`)).
				WithArgs("failed", "disk full", int64(11)).
				WillReturnResult(sqlmock.NewResult(0, tc.closed))
			if tc.closed == 0 {
				mock.ExpectRollback()
			} else {
				mock.ExpectQuery(regexp.QuoteMeta(`MAX(id)`)).WithArgs(int64(21)).
					WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(tc.latestTask))
				if tc.applied {
					mock.ExpectQuery(regexp.QuoteMeta(`SELECT download_failures`)).WithArgs(int64(21)).
						WillReturnRows(sqlmock.NewRows([]string{"n"}).AddRow(tc.priorFailures))
					mock.ExpectExec(regexp.QuoteMeta(`SET download_status = 'failed', download_failures = ?`)).
						WithArgs(tc.priorFailures+1, sqlmock.AnyArg(), int64(21)).
						WillReturnResult(sqlmock.NewResult(0, 1))
				}
				mock.ExpectCommit()
			}

			got, err := New(db).FailDownloadTaskFromAria2(context.Background(), 11, 21, "disk full")
			if err != nil {
				t.Fatal(err)
			}
			if got.Applied != tc.applied || got.Exhausted() != tc.exhausted {
				t.Fatalf("got %+v, want applied=%v exhausted=%v", got, tc.applied, tc.exhausted)
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
