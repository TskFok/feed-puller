package store

import (
	"context"
	"reflect"
	"regexp"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestListRenamedOriginals_ReplaysReusedPaths(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectQuery(regexp.QuoteMeta(`FROM rename_history`)).
		WithArgs(RenameHistoryStatusSuccess, "/d/合集/", "/d/合集/").
		WillReturnRows(sqlmock.NewRows([]string{"original_path", "renamed_path"}).
			AddRow("/d/合集/a", "/d/合集/E01").
			AddRow("/d/合集/b", "/d/合集/E02").
			AddRow("/d/合集/E02", "/d/合集/E03").
			AddRow("/d/合集/E01", "/d/合集/E02"))
	got, err := New(db).ListRenamedOriginals(context.Background(), "/d/合集")
	want := map[string]string{"/d/合集/E02": "/d/合集/a", "/d/合集/E03": "/d/合集/b"}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, %v", got, err)
	}
}
