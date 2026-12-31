// Wspólna treść strony głównej, informacji o bezpieczeństwie i FAQPage.
export const securityFaq = {
  encryption: {
    q: 'Czy baza danych i pliki są szyfrowane?',
    a: 'Tak. Supabase szyfruje dane w bazie i zapisane pliki algorytmem AES-256. Gdy wysyłasz lub pobierasz dane, połączenie chroni HTTPS z szyfrowaniem TLS.',
  },
  passwords: {
    q: 'Czy ktoś może odczytać moje hasło z bazy?',
    a: 'Nie. Supabase Auth zapisuje jednokierunkowy skrót hasła obliczony za pomocą bcrypt. Przy logowaniu sprawdza, czy wpisane hasło pasuje do skrótu. Jeśli zapomnisz hasła, możesz ustawić nowe.',
  },
  devices: {
    q: 'Jak właściciel i pracownicy potwierdzają nowe urządzenie?',
    a: 'Właściciel i pracownicy potwierdzają nowe urządzenie jednorazowym kodem z e-maila. Na zaufanym urządzeniu kod może nie być potrzebny. Przydaś nie wymaga uwierzytelniania wieloskładnikowego (MFA) przy każdym logowaniu.',
  },
  testing: {
    q: 'Czy Przydaś przeszedł niezależny test penetracyjny?',
    a: 'Nie mamy potwierdzenia niezależnego testu penetracyjnego Przydasia ani daty takiego badania. W ramach własnych testów sprawdzamy m.in., czy system odmawia dostępu do danych innej firmy.',
  },
  backups: {
    q: 'Jak często powstają kopie zapasowe i co obejmują?',
    a: 'W planie Pro Supabase codziennie tworzy kopię bazy. Mamy dostęp do kopii z ostatnich 7 dni. Od 31 grudnia 2026 r. codziennie kopiujemy też zawartość sześciu prywatnych magazynów plików. Dla kopii plików ustawiliśmy 7-dniowy okres przechowywania. Kopie i oryginały są w tym samym projekcie Supabase. Te kopie nie gwarantują odtworzenia całego projektu po jego utracie.',
  },
  admin: {
    q: 'Czy rejestrujecie dostęp administratora do danych mojej firmy?',
    a: 'Tak. W panelu superadministratora Przydasia rejestrujemy wybrane odczyty i zmiany. Zapisujemy, kto, kiedy i w jakim zakresie wykonał operację oraz z jakim wynikiem. Wpisy przechowujemy przez 90 dni. Rejestr nie zawiera treści danych ani pełnej historii dostępu przez konsolę dostawcy.',
  },
  incidents: {
    q: 'Kiedy dowiem się o naruszeniu ochrony danych?',
    a: 'Jeśli stwierdzimy naruszenie ochrony powierzonych nam danych, poinformujemy Twoją firmę bez zbędnej zwłoki. Przekażemy dostępne informacje potrzebne do oceny sytuacji i wykonania obowiązków wynikających z RODO. § 7 umowy powierzenia nie określa liczby godzin.',
  },
};
