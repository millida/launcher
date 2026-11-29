import type { Plugin, Root } from 'postcss'

export const CW_STEP: number
export function cwToken(px: number): number
export function twinSelector(selector: string, token: number): string | null
export function addContentWidthTwins(root: Root): void
export function contentWidthCss(): Plugin
export function twinsOf(css: string): string
