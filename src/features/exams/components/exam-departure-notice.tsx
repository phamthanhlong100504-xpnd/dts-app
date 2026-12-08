import { useEffect, useState } from 'react';
import { Animated, AppState, Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

const visibleForMs = 4000;

/** A brief foreground notice. It does not change the server's departure count. */
export function ExamDepartureNotice({ message, onDismiss, bottom }: {
  message: string; onDismiss: () => void; bottom: number;
}) {
  const [foreground, setForeground] = useState(() => AppState.currentState === 'active');
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => setForeground(status === 'active'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!foreground) return;
    opacity.setValue(0);
    const enter = Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true });
    let leave: ReturnType<typeof Animated.timing> | undefined;
    let active = true;
    enter.start();
    const timeout = setTimeout(() => {
      leave = Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true });
      leave.start(({ finished }) => { if (active && finished) onDismiss(); });
    }, visibleForMs);
    return () => { active = false; clearTimeout(timeout); enter.stop(); leave?.stop(); };
  }, [foreground, message, onDismiss, opacity]);
  if (!foreground) return null;
  const count = message.match(/(\d+)\/(\d+) lần/u);
  return <Animated.View accessibilityLiveRegion="polite" accessibilityRole="alert"
    style={{ position: 'absolute', bottom, left: 18, right: 18, zIndex: 20, opacity,
      transform: [{ translateY: opacity.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
      backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DBEAFE', borderRadius: 16,
      paddingLeft: 12, paddingRight: 6, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10,
      shadowColor: '#172338', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 5 }}>
    <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EFF6FF' }}>
      <SymbolView name={{ ios: 'info.circle.fill', android: 'info', web: 'info' }} size={21} tintColor="#0877F9" />
    </View>
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: '#172338' }}>
        {count ? `Đã rời màn hình · ${count[1]}/${count[2]} lần` : 'Đã rời bài thi'}
      </Text>
      <Text style={{ fontSize: 13, lineHeight: 19, color: '#64748B' }}>
        {count ? 'Đồng hồ vẫn chạy. Đạt giới hạn, bài thi sẽ tự động nộp.' : message}
      </Text>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" onPress={onDismiss}
      style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={15} tintColor="#64748B" />
    </Pressable>
  </Animated.View>;
}
