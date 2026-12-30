import { languages } from '../src/i18n.ts'

export const languagePicker = (page) => page.locator('.language-pref [role=combobox]')

export async function selectLanguage(page, code) {
  const picker = languagePicker(page)
  await picker.click()
  const list = page.locator('[data-slot=select-content][role=listbox]')
  const option =
    code === 'auto'
      ? list.locator('[data-value=auto]')
      : list.getByRole('option', { name: languages[code], exact: true })
  await option.click()
  await list.waitFor({ state: 'hidden' })
  await page.locator('.language-pref [role=combobox][data-value="' + code + '"]:enabled').waitFor()
}
