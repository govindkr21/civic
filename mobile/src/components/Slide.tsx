import { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';

let lastOrder = 0;   // shared, so the direction is right even when React rebuilds the screen

/** Fades and slides its content in whenever `k` changes. Moving to a higher `order` slides in from the right, a lower one from the left. */
export function Slide({ k, order, children }: { k: string; order: number; children: React.ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  const dir = useRef(order >= lastOrder ? 1 : -1);
  useEffect(() => {
    dir.current = order >= lastOrder ? 1 : -1;
    lastOrder = order;
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View style={{ flex: 1, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }),
      transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [32 * dir.current, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}
