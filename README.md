# ParkATX paid parking map

Interactive map of ParkATX paid parking zones and spaces in Austin, Texas.

Live site: [https://calebtung.github.io/park-atx/](https://calebtung.github.io/park-atx/)

## What it shows

- 1,835 paid zones and 12,955 individual paid spaces, colored by pricing tier
- Total mapped space capacity (the City does not publish a live occupancy feed)
- Live **Paid now** / **Free now** status from posted hours in Austin local time
- Search by street, ParkATX zone ID, or neighborhood
- Filters for pricing tier, free-right-now zones, individual spaces, and pay-area boundaries

## Data

Static files in `data/`:

- `paid_zones.geojson` — paid zones
- `paid_spaces.json` — individual space points
- `pay_areas.geojson` — paid-parking area polygons
- `pricing_schemes.json` — rate metadata and colors

## Local preview

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

## GitHub Pages

The site is static files at the repo root. GitHub Actions deploys the `master` branch with `actions/deploy-pages`. Asset and data URLs are relative (`./data/...`) so the map works under the `/park-atx/` project path.

One-time repo setup, which needs admin access:

1. Open **Settings → Pages**.
2. Set **Source** to **GitHub Actions**.
3. Re-run the **Deploy GitHub Pages** workflow on `master`.

The default branch can also be switched from `main` to `master` in **Settings → General**.
