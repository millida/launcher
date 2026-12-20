const VITE_MODE_FLAGS = ['DEV', 'PROD'] as const
const SWITCHED_OFF = ''

for (const flag of VITE_MODE_FLAGS) process.env[flag] = SWITCHED_OFF
