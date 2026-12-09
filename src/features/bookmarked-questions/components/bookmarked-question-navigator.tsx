import { BottomSheet, QuestionGrid } from '../../shared/question-sheet';
import type { BookmarkedQuestionRow } from '../bookmark-service';

export function BookmarkedQuestionNavigator({
  rows,
  currentId,
  open,
  close,
  disabled,
  onSelect,
}: {
  rows: BookmarkedQuestionRow[];
  currentId?: number;
  open: boolean;
  close: () => void;
  disabled?: boolean;
  onSelect: (id: number) => void;
}) {
  return (
    <BottomSheet visible={open} title="Chọn câu đã đánh dấu" close={close}>
      <QuestionGrid
        items={rows.map((row) => ({
          id: row.question.id,
          color: '#0877F9',
          label: 'đã lưu',
          displayNumber: row.question.id,
        }))}
        currentId={currentId}
        disabled={disabled}
        onSelect={(id) => {
          close();
          onSelect(id);
        }}
      />
    </BottomSheet>
  );
}
