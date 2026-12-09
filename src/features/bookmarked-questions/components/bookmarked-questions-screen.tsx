import { type Href, Stack, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StudyAccess } from '../../session/components/study-access';
import { useLearnerSession } from '../../session/session-store';
import { useLearnerResource } from '../../session/use-learner-resource';
import { userMessage } from '../../shared/user-message';
import {
  type BookmarkFilter,
  type BookmarkedQuestionRow,
  filterBookmarkedQuestions,
  getBookmarkedOverview,
  toggleQuestionBookmark,
} from '../bookmark-service';

function openBookmarkDetail(questionId: number, filter: BookmarkFilter) {
  router.push({
    pathname: '/bookmarked-questions/[questionId]',
    params: { questionId: String(questionId), filter },
  } as unknown as Href);
}

const FILTERS: { key: BookmarkFilter; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'theory', label: 'Lý thuyết' },
  { key: 'signs', label: 'Biển báo' },
  { key: 'situations', label: 'Sa hình' },
  { key: 'critical', label: 'Điểm liệt' },
];

function BookmarkedQuestionCard({
  row,
  removing,
  onOpen,
  onUnbookmark,
}: {
  row: BookmarkedQuestionRow;
  removing: boolean;
  onOpen: () => void;
  onUnbookmark: () => void;
}) {
  return (
    <View className="mb-3 rounded-2xl border border-gray-200 bg-white p-4">
      <Pressable accessibilityRole="button" onPress={onOpen} className="active:opacity-75">
        <View className="mb-2 flex-row items-center justify-between" style={{ gap: 8 }}>
          <View className="flex-row flex-wrap items-center" style={{ gap: 6 }}>
            <View className="rounded-full bg-blue-50 px-2.5 py-1">
              <Text className="text-xs font-semibold text-blue-700">Chương {row.chapterId}</Text>
            </View>
            {row.question.isCritical && (
              <View className="rounded-full bg-red-50 px-2.5 py-1">
                <Text className="text-xs font-semibold text-red-700">Điểm liệt</Text>
              </View>
            )}
          </View>
          <Text className="text-xs font-medium text-gray-500">Câu #{row.question.id}</Text>
        </View>
        <Text className="text-base font-semibold leading-6 text-gray-900" numberOfLines={3}>
          {row.question.text}
        </Text>
      </Pressable>
      <View className="mt-3 flex-row items-center justify-between border-t border-gray-100 pt-3">
        <Pressable
          accessibilityRole="button"
          disabled={removing}
          onPress={onUnbookmark}
          className="min-h-10 flex-row items-center rounded-lg px-2 py-1"
          style={{ gap: 6, opacity: removing ? 0.5 : 1 }}
        >
          <SymbolView name={{ ios: 'bookmark.slash', android: 'bookmark_remove', web: 'bookmark_remove' }} size={16} tintColor="#D97706" />
          <Text className="text-sm font-semibold text-amber-700">
            {removing ? 'Đang gỡ...' : 'Bỏ đánh dấu'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onOpen}
          className="min-h-10 flex-row items-center rounded-lg bg-blue-50 px-3 py-1.5"
          style={{ gap: 4 }}
        >
          <Text className="text-sm font-semibold text-blue-700">Xem chi tiết</Text>
          <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={14} tintColor="#1D4ED8" />
        </Pressable>
      </View>
    </View>
  );
}

function LicensedBookmarkedQuestions() {
  const insets = useSafeAreaInsets();
  const licenseClass = useLearnerSession((state) => state.session?.profile.selectedLicenseClass) ?? '';
  const [filter, setFilter] = useState<BookmarkFilter>('all');
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadBookmarks = useCallback(() => getBookmarkedOverview(licenseClass), [licenseClass]);
  const { data, error, loading, reload } = useLearnerResource(`bookmarked-questions:${licenseClass}`, loadBookmarks);

  const filtered = useMemo(
    () => (data ? filterBookmarkedQuestions(data.questions, filter) : []),
    [data, filter],
  );

  async function handleUnbookmark(row: BookmarkedQuestionRow) {
    if (removingId !== null) return;
    setRemovingId(row.question.id);
    setActionError(null);
    try {
      await toggleQuestionBookmark(row.chapterId, row.question.id, licenseClass, false);
      reload();
    } catch (failure) {
      setActionError(userMessage(failure));
    } finally {
      setRemovingId(null);
    }
  }

  const header = (
    <Stack.Screen
      options={{
        title: 'Câu đã đánh dấu',
        headerShown: true,
        headerTitleAlign: 'center',
        headerBackButtonDisplayMode: 'minimal',
        headerStyle: { backgroundColor: '#FFFFFF' },
        headerTintColor: '#111827',
        headerTitleStyle: { fontSize: 18, fontWeight: '600' },
      }}
    />
  );

  if (loading && !data) {
    return (
      <>
        {header}
        <View className="flex-1 items-center justify-center bg-gray-50">
          <ActivityIndicator size="large" color="#0877F9" />
          <Text className="mt-3 text-base text-gray-600">Đang tải danh sách câu đã đánh dấu...</Text>
        </View>
      </>
    );
  }

  if (error || !data) {
    return (
      <>
        {header}
        <View className="flex-1 justify-center bg-white px-6">
          <Text className="text-lg font-semibold text-red-700">Chưa tải được danh sách câu đã đánh dấu.</Text>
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

  return (
    <>
      {header}
      <ScrollView
        className="flex-1 bg-gray-50"
        contentContainerStyle={{ padding: 16, paddingBottom: Math.max(24, insets.bottom + 16) }}
      >
        <View className="mb-4 rounded-2xl border border-blue-100 bg-white p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                Kho ôn tập · Hạng {licenseClass}
              </Text>
              <Text className="mt-1 text-2xl font-bold text-gray-900">
                {data.total} câu đã đánh dấu
              </Text>
            </View>
            {filtered.length > 0 && (
              <Pressable
                accessibilityRole="button"
                onPress={() => openBookmarkDetail(filtered[0].question.id, filter)}
                className="min-h-11 items-center justify-center rounded-xl bg-blue-600 px-4"
              >
                <Text className="text-base font-semibold text-white">Ôn tập ({filtered.length})</Text>
              </Pressable>
            )}
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4">
          <View className="flex-row" style={{ gap: 8 }}>
            {FILTERS.map((item) => {
              const active = filter === item.key;
              const count = filterBookmarkedQuestions(data.questions, item.key).length;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  onPress={() => setFilter(item.key)}
                  className="min-h-10 flex-row items-center rounded-full border px-3.5"
                  style={{
                    backgroundColor: active ? '#0877F9' : '#FFFFFF',
                    borderColor: active ? '#0877F9' : '#E5E7EB',
                  }}
                >
                  <Text className="text-sm font-semibold" style={{ color: active ? '#FFFFFF' : '#374151' }}>
                    {item.label} ({count})
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        {actionError && (
          <View className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
            <Text className="text-sm text-red-700">{actionError}</Text>
          </View>
        )}

        {filtered.length === 0 ? (
          <View className="items-center rounded-2xl border border-gray-200 bg-white px-6 py-10">
            <View className="mb-3 h-14 w-14 items-center justify-center rounded-full bg-blue-50">
              <SymbolView name={{ ios: 'bookmark.fill', android: 'bookmark', web: 'bookmark' }} size={26} tintColor="#0877F9" />
            </View>
            <Text className="text-center text-lg font-semibold text-gray-900">
              {data.total === 0 ? 'Chưa có câu hỏi nào được đánh dấu' : 'Không có câu đánh dấu trong mục này'}
            </Text>
            <Text className="mt-2 text-center text-sm leading-5 text-gray-600">
              {data.total === 0
                ? 'Khi học theo chương, hãy chạm biểu tượng đánh dấu ở những câu cần xem lại.'
                : 'Hãy chọn bộ lọc "Tất cả" để xem toàn bộ câu hỏi đã lưu.'}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => (data.total === 0 ? router.push('/chapters') : setFilter('all'))}
              className="mt-5 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-5"
            >
              <Text className="text-base font-semibold text-white">
                {data.total === 0 ? 'Đi tới ôn tập chương' : 'Xem tất cả'}
              </Text>
            </Pressable>
          </View>
        ) : (
          filtered.map((row) => (
            <BookmarkedQuestionCard
              key={row.question.id}
              row={row}
              removing={removingId === row.question.id}
              onOpen={() => openBookmarkDetail(row.question.id, filter)}
              onUnbookmark={() => { void handleUnbookmark(row); }}
            />
          ))
        )}
      </ScrollView>
    </>
  );
}

export default function BookmarkedQuestionsScreen() {
  return (
    <StudyAccess>
      <LicensedBookmarkedQuestions />
    </StudyAccess>
  );
}
