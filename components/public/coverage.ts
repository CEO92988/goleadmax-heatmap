/** The public map is row-major, north up. Missing points are failed checks. */
export function mapBreakdown(ranks: ReadonlyMap<number, number | null>, size: number) {
  let checked = 0, top = 0, near = 0, absent = 0;
  const zones = new Map<string, number>();
  const center = (size - 1) / 2;
  for (let i = 0; i < size * size; i++) {
    const rank = ranks.get(i);
    if (rank === undefined) continue;
    checked++;
    if (rank === null) absent++;
    else if (rank <= 3) top++;
    else if (rank <= 10) {
      near++;
      const x = i % size - center, y = Math.floor(i / size) - center;
      const zone = ((y < 0 ? "north" : y > 0 ? "south" : "") +
        (x < 0 ? "west" : x > 0 ? "east" : "")) || "center";
      zones.set(zone, (zones.get(zone) ?? 0) + 1);
    }
  }
  const peak = Math.max(0, ...zones.values());
  const areas = [...zones].filter(([, n]) => n === peak).map(([name]) => name);
  const skipped = size * size - checked;
  const next = !checked ? "No completed checks. Wait for usable data before comparing areas."
    : skipped ? "Some checks failed. Review the missing points before choosing a neighborhood."
    : near ? "Compare your listing with the top three at a yellow point inside your service area."
    : top === checked ? "Check whether strong visibility is turning into booked jobs before expanding your grid."
    : "Confirm your listing and service category, then compare nearby points with those farther away.";
  return { checked, top, near, deep: checked - top - near - absent, absent, skipped, areas, peak, next };
}
