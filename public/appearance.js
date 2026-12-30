// Run before the stylesheet and application modules. The app can use a
// different theme than the OS, even when opening the quick capture window.
;(() => {
  try {
    const value = localStorage.getItem('polka.theme')
    const dark = value === 'dark' || (value !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.classList.toggle('dark', dark)
    document.querySelector('meta[name="color-scheme"]').content = dark ? 'dark' : 'light'
  } catch {
    // When storage is unavailable, the browser already knows the OS theme.
  }
})()
