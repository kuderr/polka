import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
export function cn(...a: ClassValue[]) {
  return twMerge(clsx(a))
}
