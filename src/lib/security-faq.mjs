// Te same odpowiedzi na stronie głównej, w FAQPage i w centrum bezpieczeństwa.
export const securityFaq = {
  encryption: {
    q: 'Czy baza danych i pliki są szyfrowane?',
    a: 'Tak. Według dokumentacji Supabase nasza baza i pliki są szyfrowane w spoczynku algorytmem AES-256. Połączenie Twojej przeglądarki z Przydasiem jest szyfrowane przez HTTPS (TLS).',
  },
  passwords: {
    q: 'Jak Przydaś przechowuje moje hasło?',
    a: 'Gdy używasz hasła do Przydasia, Supabase Auth zapisuje jego jednokierunkowy skrót bcrypt z osobną losową wartością dla każdego hasła. Przy logowaniu sprawdza, czy hasło pasuje. Zapomniane hasło możesz zastąpić nowym.',
  },
  devices: {
    q: 'Czy właściciel i pracownicy mogą włączyć MFA?',
    a: 'Tak. Otwórz „Mój profil”. W sekcji „Dodatkowe zabezpieczenie konta” wybierz „Włącz dodatkowe zabezpieczenie”. Kod z aplikacji uwierzytelniającej (MFA) jest potrzebny m.in. do potwierdzenia sesji przy otwieraniu dokumentów Sejfu i przy eksporcie danych firmy przez właściciela. Nie wymagamy go przy każdym logowaniu. Nową przeglądarkę potwierdzasz osobno kodem z e-maila.',
  },
  backups: {
    q: 'Jak często powstają kopie bazy i plików?',
    a: 'Codziennie. Supabase przechowuje kopie bazy danych z ostatnich 7 dni. Nowe i zmienione pliki kopiujemy osobno. Ich 7-dniową historię wersji prowadzimy od 31 grudnia 2026 r.',
  },
  restore: {
    q: 'Co udało się odzyskać z kopii zapasowej?',
    a: 'W teście z 31 grudnia 2026 r. odtworzyliśmy bazę z fikcyjnymi danymi i wszystkie 44 pliki. Po zalogowaniu do Przydasia sprawdziliśmy rezerwację. Nazwa kontrahenta, termin i kwota zgadzały się z oryginałem.',
  },
  admin: {
    q: 'Czy rejestrujecie każdy dostęp administratorów?',
    a: 'Nie każdy. W panelu superadministratora Przydasia zapisujemy wybrane odczyty i zmiany. Rejestr wskazuje, kto, kiedy i w jakim zakresie wykonał operację oraz jej wynik, jeśli udało się go potwierdzić. Nie zapisujemy w nim treści dokumentów. Wpisy starsze niż 90 dni usuwamy w cyklu godzinowym.',
  },
  testing: {
    q: 'Jak testujecie ochronę danych mojej firmy?',
    a: 'W testach wewnętrznych sprawdzamy m.in., czy serwer blokuje dostęp do danych firmy, do której użytkownik nie należy. Sama znajomość numeru rezerwacji nie wystarcza, żeby zobaczyć jej szczegóły.',
  },
  incidents: {
    q: 'Kiedy dowiem się o naruszeniu ochrony danych?',
    a: 'Jeśli stwierdzimy naruszenie ochrony powierzonych nam danych, poinformujemy Twoją firmę bez zbędnej zwłoki. Przekażemy dostępne informacje potrzebne do oceny sytuacji i wykonania obowiązków wynikających z RODO. § 7 umowy powierzenia nie określa liczby godzin.',
  },
};
