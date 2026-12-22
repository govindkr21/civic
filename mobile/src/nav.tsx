import { createContext, useContext } from 'react';

export type Nav = { go: (name: string, params?: any, replace?: boolean) => void; back: () => void; tab: (k: string) => void };
export const NavCtx = createContext<Nav>({ go() {}, back() {}, tab() {} });
export const useNav = () => useContext(NavCtx);
