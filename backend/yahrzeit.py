"""Yahrzeit dates: the yearly anniversary of a death on the Hebrew calendar.

A person's yahrzeit is worked out from their Hebrew date of death:

* the date carved on the stone, when its day, month and year are all on record;
* otherwise a full civil date of death carved on the stone, converted to the
  Hebrew calendar with pyluach on the assumption that the death came before
  sunset (the user's decision, 30 November 2026). A derived civil date, which
  is a range, is not used.

People with neither get no yahrzeit, and no reminders can be set for them.

The anniversary follows the rules of Reingold and Dershowitz (Calendrical
Calculations), on pyluach's month numbers (1 Nisan … 7 Tishrei … 12 Adar,
Adar I in a leap year, 13 Adar II):

• A death on 30 Cheshvan or 30 Kislev whose first anniversary fell in a year
  when that month had only 29 days is kept on the last day of the month (the
  29th or the 30th, the day before 1 Kislev or 1 Tevet). Otherwise it is
  counted from the 1st like any other date (the last rule below), and so
  falls on 1 Kislev or 1 Tevet in a year without a 30th.
• A death in Adar II is kept in the last month of each year: Adar II in a
  leap year, Adar in a common one.
• A death on 30 Adar I, which exists only in leap years, is kept on 30 Shevat
  in a common year.
• Any other death is kept on the same day of the same month, counted from the
  1st, so a 30th in a month that has only 29 days that year falls on the 1st
  of the next month. A death in Adar of a common year is kept in Adar I in a
  leap year.

The civil date stored is the civil day the anniversary falls on. It begins at
sunset on the evening before, when the reminders, sent that morning, arrive.

`refresh(conn)` keeps the yahrzeit table holding YEARS_AHEAD years of dates
for everyone: import.py runs it after every load, tributes_db.py when it sets
up the tables, and send_reminders.py before each day's emails, so the dates
never run out.
"""
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import psycopg
from pyluach import dates, hebrewcal

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
YEARS_AHEAD = 10                                # Hebrew years stored, from the current one
ARGENTINA   = timezone(timedelta(hours=-3))     # the cemetery's time zone, which has no summer time
CHESHVAN, KISLEV, TEVET, SHEVAT = 8, 9, 10, 11  # pyluach's month numbers
ADAR, ADAR_II = 12, 13                          # 12 is Adar I in a leap year

PEOPLE_SQL = """
    SELECT id, death_day, death_month, death_year, death_year_upper,
           death_day_he, death_month_he, death_year_he
      FROM person
"""
# One statement each for all the rows: the arrays hold one value per row.
DELETE_OTHERS_SQL = """
    DELETE FROM yahrzeit
     WHERE (person_id, hebrew_year) NOT IN
           (SELECT * FROM unnest(%s::uuid[], %s::smallint[]))
"""
# A date that moved (after a corrected transcription) is to be reminded of again.
UPSERT_SQL = """
    INSERT INTO yahrzeit (person_id, hebrew_year, hebrew_month, hebrew_day, civil_date)
    SELECT * FROM unnest(%s::uuid[], %s::smallint[], %s::smallint[], %s::smallint[], %s::date[])
    ON CONFLICT (person_id, hebrew_year) DO UPDATE
       SET hebrew_month = EXCLUDED.hebrew_month,
           hebrew_day = EXCLUDED.hebrew_day,
           civil_date = EXCLUDED.civil_date,
           reminder_sent_at = CASE WHEN yahrzeit.civil_date = EXCLUDED.civil_date
                                   THEN yahrzeit.reminder_sent_at END
"""


@dataclass(frozen=True)
class HebrewDay:
    """A day of the Hebrew calendar, with months numbered as pyluach numbers them."""
    year: int
    month: int
    day: int


# ═════════════════════════════════════════════════════════════════════════════
# THE DATE OF DEATH
# ═════════════════════════════════════════════════════════════════════════════
def argentina_today() -> date:
    """Return today's date in Argentina, where the cemetery and most visitors are."""
    return datetime.now(ARGENTINA).date()


def is_real_hebrew_date(year: int, month: int, day: int) -> bool:
    """True if the Hebrew year has that month and the month has that day."""
    if month == ADAR_II and not hebrewcal.Year(year).leap:
        return False
    return 1 <= month <= 13 and 1 <= day <= len(hebrewcal.Month(year, month))


def hebrew_date_of_death(person: dict) -> HebrewDay | None:
    """Return the Hebrew date of death that a person's yahrzeit is kept from.

    Args:
        person: a person row with the death_day, death_month, death_year,
            death_year_upper, death_day_he, death_month_he and death_year_he
            columns.

    Returns:
        The carved Hebrew date when it is complete and real; otherwise the
        carved civil date, if complete, converted as if the death came before
        sunset; otherwise None.
    """
    hebrew = (person["death_year_he"], person["death_month_he"], person["death_day_he"])
    if None not in hebrew and is_real_hebrew_date(*hebrew):
        return HebrewDay(*hebrew)
    civil = (person["death_year"], person["death_month"], person["death_day"])
    # An upper year means a derived range, not a carved date.
    if None in civil or person["death_year_upper"] is not None:
        return None
    try:
        converted = dates.GregorianDate(*civil).to_heb()
    except ValueError:                          # a day the month does not have
        return None
    return HebrewDay(converted.year, converted.month, converted.day)


# ═════════════════════════════════════════════════════════════════════════════
# THE ANNIVERSARY
# ═════════════════════════════════════════════════════════════════════════════
def month_length(year: int, month: int) -> int:
    """Return how many days a Hebrew month has in a year (29 or 30)."""
    return len(hebrewcal.Month(year, month))


def anniversary(death: HebrewDay, year: int) -> dates.HebrewDate:
    """Return the yahrzeit of a death in a later Hebrew year (see the module's rules).

    Args:
        death: the Hebrew date of death.
        year: a Hebrew year after the year of death.

    Returns:
        The day the anniversary falls on in that year.
    """
    first_year = death.year + 1                 # the year of the first anniversary
    if death.month == CHESHVAN and death.day == 30 and month_length(first_year, CHESHVAN) == 29:
        return dates.HebrewDate(year, KISLEV, 1) - 1
    if death.month == KISLEV and death.day == 30 and month_length(first_year, KISLEV) == 29:
        return dates.HebrewDate(year, TEVET, 1) - 1
    if death.month == ADAR_II:
        last_month = ADAR_II if hebrewcal.Year(year).leap else ADAR
        return dates.HebrewDate(year, last_month, death.day)
    if death.month == ADAR and death.day == 30 and not hebrewcal.Year(year).leap:
        return dates.HebrewDate(year, SHEVAT, 30)
    # Counting from the 1st carries a missing 30th over into the next month.
    return dates.HebrewDate(year, death.month, 1) + (death.day - 1)


def anniversaries(death: HebrewDay, first_year: int, count: int = YEARS_AHEAD) -> list[tuple]:
    """Return a death's yahrzeits in `count` Hebrew years from `first_year`.

    Years up to the year of death are skipped, since an anniversary comes after it.

    Returns:
        (Hebrew year, the Hebrew day of the anniversary, its civil date) for each year.
    """
    result = []
    for year in range(max(first_year, death.year + 1), first_year + count):
        day = anniversary(death, year)
        result.append((year, day, day.to_pydate()))
    return result


# ═════════════════════════════════════════════════════════════════════════════
# THE TABLE
# ═════════════════════════════════════════════════════════════════════════════
def refresh(conn: psycopg.Connection, today: date | None = None) -> int:
    """Make the yahrzeit table hold YEARS_AHEAD Hebrew years of dates for everyone.

    The years start with the Hebrew year of `today`. Rows for other years,
    and for people who no longer have a date, are deleted; a row whose civil
    date changed is marked as not reminded yet.

    Args:
        conn: an open connection, in a transaction that commits the change.
        today: the day to count from; today in Argentina when None.

    Returns:
        How many yahrzeit dates the table holds.
    """
    first_year = dates.GregorianDate.from_pydate(today or argentina_today()).to_heb().year
    columns = ([], [], [], [], [])               # person ids, years, months, days, civil dates
    for person in conn.execute(PEOPLE_SQL):
        death = hebrew_date_of_death(person)
        if death is None:
            continue
        for year, day, civil in anniversaries(death, first_year):
            for column, value in zip(columns, (person["id"], year, day.month, day.day, civil)):
                column.append(value)
    conn.execute(DELETE_OTHERS_SQL, (columns[0], columns[1]))
    conn.execute(UPSERT_SQL, columns)
    return len(columns[0])
