package store

import (
	"context"
	"regexp"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestFillSubscriptionItemStats(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	mock.ExpectQuery(regexp.QuoteMeta(`WHERE subscription_id IN (?, ?)`)).
		WithArgs(int64(3), int64(7)).
		WillReturnRows(sqlmock.NewRows([]string{"subscription_id", "total", "waiting", "problem"}).AddRow(3, 12, 2, 1))

	subs := []Subscription{{ID: 3}, {ID: 7}}
	if err := New(db).FillSubscriptionItemStats(context.Background(), subs); err != nil {
		t.Fatalf("FillSubscriptionItemStats: %v", err)
	}
	if got := *subs[0].ItemStats; got != (SubscriptionItemStats{Total: 12, Waiting: 2, Problem: 1}) {
		t.Fatalf("subs[0] = %+v", got)
	}
	if got := *subs[1].ItemStats; got != (SubscriptionItemStats{}) {
		t.Fatalf("没有条目的订阅应为全零，got %+v", got)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestFillSubscriptionItemStats_EmptyListSkipsQuery(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := New(db).FillSubscriptionItemStats(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
