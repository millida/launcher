import type { Plugin } from 'postcss'

export const ROOT_CLASSES: string[]
export function splitList(text: string): string[]
export function weight(selector: string): [number, number, number] | null
export function writeOut(selector: string): string[]
export function keyedCss(): Plugin
