import { getTimezone } from 'countries-and-timezones'
import countryToCurrency from 'country-to-currency'

const byCountry = countryToCurrency as Record<string, string>

/** Every currency in everyday use somewhere, by code. */
export const CURRENCIES = [...new Set(Object.values(byCountry))].sort()

const names = new Intl.DisplayNames(['en'], { type: 'currency' })
export const currencyName = (code: string) => names.of(code) ?? code

/**
 * Guesses the local currency from the device's time zone, which follows where
 * someone is without asking for location permission or calling a service.
 */
export function guessCurrency(
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  language = navigator.language,
): string {
  let region = ''
  try {
    region = new Intl.Locale(language).region ?? ''
  } catch {
    // An unreadable language tag just means one less hint.
  }
  const countries: string[] = getTimezone(zone)?.countries ?? []
  // Some zones span countries; the language setting breaks the tie.
  const country = countries.includes(region) ? region : countries[0] ?? region
  return byCountry[country] ?? 'USD'
}
