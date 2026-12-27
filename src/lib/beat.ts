// Такт покоя живёт в общем выключателе окна (renderGate): там же решается, когда он идёт, а когда спит.
export { cancelBeat, requestBeat } from './renderGate'
export const BEAT_MS = 1000 / 30
