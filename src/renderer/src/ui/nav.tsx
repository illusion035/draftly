import { createContext, useContext } from 'react'

export type Screen = 'play' | 'climb' | 'matches' | 'champions' | 'players'
export interface Nav { go: (s: Screen) => void; openMatch: (id: number) => void; search: () => void; settings: () => void }
export const NavContext = createContext<Nav>(null!)
export const useNav = () => useContext(NavContext)
