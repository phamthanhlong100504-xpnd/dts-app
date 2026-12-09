import { type Href, Stack, router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { splitExplanationParagraphs } from '../../chapter-learning/components/chapter-question-content';
import { QuestionImage } from '../../chapter-learning/components/question-image';
import { StudyAccess } from '../../session/components/study-access';
import { useLearnerSession } from '../../session/session-store';
import { useLearnerResource } from '../../session/use-learner-resource';
import { answerText, explanationText, questionText } from '../../shared/question-text';
import { userMessage } from '../../shared/user-message';
import { createWrongQuestionSwipe } from '../../wrong-questions/wrong-question-swipe';
import {
  type BookmarkFilter,
  type BookmarkedQuestionRow,
  filterBookmarkedQuestions,
  getBookmarkedOverview,
  isBookmarkFilter,
  toggleQuestionBookmark,
} from '../bookmark-service';
import { BookmarkedQuestionNavigator } from './bookmarked-question-navigator';

function BookmarkedQuestionDetail({ initialQuestionId, filter }: { initialQuestionId: number; filter: BookmarkFilter }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const licenseClass = useLearnerSession((state) => state.session?.profile.selectedLicenseClass) ?? '';
  const scrollRef = useRef<ScrollViewInstance>(null);

  const loadBookmarks = useCallback(() => getBookmarkedOverview(licenseClass), [licenseClass]);
  const { data, error, loading, reload } = useLearnerResource(`bookmarked-questions:${licenseClass}`, loadBookmarks);

  const rows = useMemo(
    () => (data ? filterBookmarkedQuestions(data.questions, filter) : []),
    [data, filter],
  );

  const [currentId, setCurrentId] = useState<number>(initialQuestionId);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, string>>({});
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [unbookmarkedIds, setUnbookmarkedIds] = useState<Record<number, boolean>>({});
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [bookmarkError, setBookmarkError] = useState<string | null>(null);

  const activeRow: BookmarkedQuestionRow | undefined =
    rows.find((row) => row.question.id === currentId) ?? rows[0];
  const position = activeRow ? rows.findIndex((row) => row.question.id === activeRow.question.id) : -1;

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [activeRow?.question.id]);

  function moveBy(direction: -1 | 1) {
    if (rows.length === 0 || position < 0) return;
    const nextIndex = position + direction;
    if (nextIndex < 0 || nextIndex >= rows.length) return;
    setCurrentId(rows[nextIndex].question.id);
    setBookmarkError(null);
  }

  const swipeHandlers = createWrongQuestionSwipe(navigatorOpen || bookmarkBusy || rows.length <= 1, (direction) => {
    moveBy(direction);
  });

  const title = activeRow ? `Câu ${position + 1}/${rows.length} · Đã đánh dấu` : 'Câu đã đánh dấu';
  const header = (
    <Stack.Screen
      options={{
        title,
        headerShown: true,
        headerTitleAlign: 'center',
        headerBackButtonDisplayMode: 'minimal',
        headerStyle: { backgroundColor: '#FFFFFF' },
        headerTintColor: '#111827',
        headerTitle: () => (
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{
              maxWidth: Math.max(120, width - 144),
              fontSize: 18,
              lineHeight: 24,
              fontWeight: '600',
              color: '#111827',
              textAlign: 'center',
            }}
          >
            {title}
          </Text>
        ),
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chọn câu hỏi"
            disabled={loading || !data || rows.length === 0}
            onPress={() => setNavigatorOpen(true)}
            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <SymbolView name={{ ios: 'square.grid.3x3.fill', android: 'grid_view', web: 'grid_view' }} size={23} tintColor="#0877F9" />
          </Pressable>
        ),
      }}
    />
  );

  if (loading && !data) {
    return (
      <>
        {header}
        <View className="flex-1 items-center justify-center bg-white">
          <ActivityIndicator size="large" color="#0877F9" />
          <Text className="mt-3 text-base text-gray-600">Đang tải câu hỏi đã đánh dấu...</Text>
        </View>
      </>
    );
  }

  if (error || !data) {
    return (
      <>
        {header}
        <View className="flex-1 justify-center bg-white px-6">
          <Text className="text-lg font-semibold text-red-700">Chưa tải được dữ liệu câu hỏi.</Text>
          <Text selectable className="mt-2 text-base text-red-700">{userMessage(error)}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={reload}
            className="mt-5 min-h-14 items-center justify-center rounded-xl bg-blue-600 px-5"
          >
            <Text className="text-lg font-semibold text-white">Thử lại</Text>
          </Pressable>
        </View>
      </>
    );
  }

  if (!activeRow) {
    return (
      <>
        {header}
        <View className="flex-1 items-center justify-center bg-white px-6">
          <Text className="text-center text-lg font-semibold text-gray-900">Không còn câu hỏi đã đánh dấu</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/bookmarked-questions' as Href)}
            className="mt-5 min-h-14 items-center justify-center rounded-xl bg-blue-600 px-5"
          >
            <Text className="text-lg font-semibold text-white">Về danh sách câu đánh dấu</Text>
          </Pressable>
        </View>
      </>
    );
  }

  const { question } = activeRow;
  const selectedKey = selectedAnswers[question.id];
  const isUnbookmarked = !!unbookmarkedIds[question.id];
  const correctAnswer = question.referenceAnswer;
  const feedbackOpen = !!correctAnswer && (!!revealedIds[question.id] || !!selectedKey);

  async function handleToggleBookmark() {
    if (bookmarkBusy || !activeRow) return;
    const nextState = isUnbookmarked;
    setBookmarkBusy(true);
    setBookmarkError(null);
    try {
      await toggleQuestionBookmark(activeRow.chapterId, activeRow.question.id, licenseClass, nextState);
      setUnbookmarkedIds((prev) => ({ ...prev, [activeRow.question.id]: !nextState }));
    } catch (failure) {
      setBookmarkError(userMessage(failure));
    } finally {
      setBookmarkBusy(false);
    }
  }

  return (
    <>
      {header}
      <View className="flex-1 bg-white" {...swipeHandlers}>
        <ScrollView ref={scrollRef} className="flex-1" contentContainerStyle={{ padding: 20, paddingBottom: 32 }}>
          <View className="mb-3 flex-row items-center justify-between" style={{ gap: 8 }}>
            <View className="flex-row flex-wrap items-center" style={{ gap: 6, flex: 1 }}>
              <View className="rounded-full bg-blue-50 px-3 py-1">
                <Text className="text-xs font-semibold text-blue-700">Chương {activeRow.chapterId}</Text>
              </View>
              {question.isCritical && (
                <View className="rounded-full bg-red-50 px-3 py-1">
                  <Text className="text-xs font-semibold text-red-700">Điểm liệt</Text>
                </View>
              )}
            </View>

            <Pressable
              accessibilityRole="button"
              disabled={bookmarkBusy}
              onPress={() => { void handleToggleBookmark(); }}
              className="min-h-10 flex-row items-center rounded-full border px-3 py-1"
              style={{
                gap: 6,
                backgroundColor: isUnbookmarked ? '#F9FAFB' : '#FEF3C7',
                borderColor: isUnbookmarked ? '#D1D5DB' : '#F59E0B',
                opacity: bookmarkBusy ? 0.55 : 1,
              }}
            >
              <SymbolView
                name={{ ios: 'bookmark.fill', android: 'bookmark', web: 'bookmark' }}
                size={15}
                tintColor={isUnbookmarked ? '#6B7280' : '#D97706'}
              />
              <Text className="text-xs font-semibold" style={{ color: isUnbookmarked ? '#4B5563' : '#B45309' }}>
                {isUnbookmarked ? 'Lưu lại' : 'Đã đánh dấu'}
              </Text>
            </Pressable>
          </View>

          {bookmarkError && (
            <View className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2">
              <Text className="text-sm text-red-700">{bookmarkError}</Text>
            </View>
          )}

          <Text className="mb-4 text-gray-900" style={{ ...questionText, fontWeight: '600', lineHeight: 27 }}>
            Câu {position + 1}/{rows.length}: {question.text}
          </Text>

          <QuestionImage key={question.id} question={question} scope={data.scope} />

          {question.choices.map((choice) => {
            const isSelected = selectedKey === choice.key;
            const isCorrectChoice = feedbackOpen && correctAnswer === choice.key;
            const isWrongSelected = feedbackOpen && isSelected && correctAnswer !== choice.key;
            return (
              <Pressable
                key={choice.key}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => setSelectedAnswers((prev) => ({ ...prev, [question.id]: choice.key }))}
                className="mb-3 min-h-16 flex-row items-center rounded-xl px-4 py-3"
                style={{
                  backgroundColor: isCorrectChoice ? '#DCFCE7' : isWrongSelected ? '#FEE2E2' : isSelected ? '#EFF6FF' : '#F3F4F6',
                  borderColor: isCorrectChoice ? '#16A34A' : isWrongSelected ? '#EF4444' : isSelected ? '#0877F9' : 'transparent',
                  borderWidth: 1,
                }}
              >
                <View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-white">
                  <Text className="text-lg font-bold text-gray-900" style={answerText}>{choice.key}</Text>
                </View>
                <Text className="flex-1 text-lg leading-7 text-gray-900" style={answerText}>{choice.text}</Text>
              </Pressable>
            );
          })}

          <View className="mt-1 flex-row items-center justify-between">
            <Pressable
              accessibilityRole="button"
              disabled={!correctAnswer}
              onPress={() => setRevealedIds((prev) => ({ ...prev, [question.id]: !feedbackOpen }))}
              className="min-h-11 flex-row items-center"
              style={{ gap: 6, opacity: !correctAnswer ? 0.45 : 1 }}
            >
              <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={16} tintColor="#16A34A" />
              <Text className="font-semibold text-green-600" style={{ fontSize: 15 }}>
                {feedbackOpen ? 'Ẩn đáp án' : 'Hiện đáp án'}
              </Text>
            </Pressable>
          </View>

          {feedbackOpen && (
            <View className="mt-2 rounded-xl border border-blue-100 bg-blue-50 p-4">
              <Text className="text-lg font-semibold leading-7 text-gray-900" style={answerText}>
                Đáp án đúng: {correctAnswer}
              </Text>
              <Text className="mt-3 text-lg font-semibold leading-7 text-gray-900" style={answerText}>Giải thích</Text>
              {splitExplanationParagraphs(question.explanation || 'Chưa có giải thích cho câu này.').map((paragraph, index) => (
                <Text
                  key={index}
                  className="text-lg leading-7 text-gray-800"
                  style={{ ...explanationText, marginTop: index === 0 ? 4 : 10 }}
                >
                  {paragraph}
                </Text>
              ))}
            </View>
          )}
        </ScrollView>

        <View
          className="flex-row items-center border-t border-gray-200 bg-white px-5 pt-3"
          style={{ gap: 12, paddingBottom: Math.max(12, insets.bottom) }}
        >
          <Pressable
            accessibilityRole="button"
            disabled={position <= 0}
            onPress={() => moveBy(-1)}
            className="min-h-12 flex-1 items-center justify-center rounded-xl border border-gray-200 bg-white"
            style={{ opacity: position <= 0 ? 0.45 : 1 }}
          >
            <Text className="text-base font-semibold text-gray-900">Câu trước</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={position < 0 || position >= rows.length - 1}
            onPress={() => moveBy(1)}
            className="min-h-12 flex-1 items-center justify-center rounded-xl bg-blue-600"
            style={{ opacity: position < 0 || position >= rows.length - 1 ? 0.45 : 1 }}
          >
            <Text className="text-base font-semibold text-white">Câu tiếp</Text>
          </Pressable>
        </View>
      </View>

      <BookmarkedQuestionNavigator
        rows={rows}
        currentId={activeRow.question.id}
        open={navigatorOpen}
        close={() => setNavigatorOpen(false)}
        onSelect={(id) => {
          setCurrentId(id);
          setBookmarkError(null);
        }}
      />
    </>
  );
}

export default function BookmarkedQuestionScreen() {
  const params = useLocalSearchParams<{ questionId?: string; filter?: string }>();
  const questionId = Number(params.questionId);
  const filter: BookmarkFilter = isBookmarkFilter(params.filter) ? params.filter : 'all';

  return (
    <StudyAccess>
      {Number.isSafeInteger(questionId) && questionId > 0 ? (
        <BookmarkedQuestionDetail initialQuestionId={questionId} filter={filter} />
      ) : (
        <View className="flex-1 justify-center bg-white p-6">
          <Text className="text-lg text-gray-900">Đường dẫn câu hỏi chưa hợp lệ.</Text>
        </View>
      )}
    </StudyAccess>
  );
}
