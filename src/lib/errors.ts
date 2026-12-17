

export const errorText = (error: unknown) => typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error)
