# Credits

## Hero

`assets/hero.png` is a screenshot of the live site: the operations wall at `/ops`, and the phone passenger app at `/`. The ground behind those shots is flat. There is no illustration.

The ground is the day reading colour from [Dr Non’s Palette](https://dao.nonarkara.org/PALETTE-DESIGN.md), chapter 3, source plate 69 (Warm Gray `#a1a39a` and Black `#111314`). Day reading ground `#d5d6d2` is the lighter source mixed 55% toward white. The type is the source black, `#111314`. Screen values are approximations of printed colour, as that project states.

The historical combination is Sanzo Wada’s, via the dataset in [`mattdesl/dictionary-of-colour-combinations`](https://github.com/mattdesl/dictionary-of-colour-combinations) (MIT, copyright © 2020 Matt DesLauriers), which corrected data first compiled by Dain M. Blodorn Kim for `dblodorn/sanzo-wada`. This repository is not affiliated with Seigensha, the Wada estate, or those data authors, and it does not reproduce scans or cover art.

The dataset’s MIT notice:

> Copyright (c) 2020 Matt DesLauriers
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Closing panel

`assets/manga.jpg` is original AI-assisted art made for this project.

The Dr Non pose sheet in `src/assets/dr-non-poses.webp` was supplied by Dr Non Arkaraprasertkul for the rider and toolkit guides.

## The island on the rider's page

`src/data/island.json` is drawn by `scripts/build-island.py` from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) open dataset on AWS (Mapzen, Tilezen). Only the heights of the land are used; the lines in the sea mark distance from the shore, not depth. The tiles are open data; Mapzen asks for the attribution given in its [source list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

`src/data/ride.json`, the hills along the airport bus road and where the sea is beside it, is worked out by `scripts/build-ride.py` from the same Terrain Tiles.

The rider's typeface is [Kanit](https://github.com/cadsondemak/kanit) by Cadson Demak, SIL Open Font License 1.1, packaged by [Fontsource](https://fontsource.org/fonts/kanit).

## The hotel search and the instruction sheet

`public/data/stays.json` is built by `scripts/build-hotels.py` from [Overture Maps](https://overturemaps.org/) places, release 2026-12-16.0 ([CDLA-Permissive-2.0](https://cdla.dev/permissive-2-0/), with some records under Apache-2.0). Walks and drives are measured on Overture's transportation theme, which is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. The list is large but not complete: places whose position could not be confirmed are left out.

Taxi, van and app-car prices in `src/data/arrival-prices.json` are ranges read from the guides named in that file on 24 December 2026.

The instruction sheet is set in [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) and Noto Sans Thai by the Noto Project, SIL Open Font License 1.1, packaged by [Fontsource](https://fontsource.org/fonts/noto-sans). Its drawings were made for this project.

## The two direct roads in the funding case

`src/data/directRoads.json` is built by `scripts/build-direct-roads.py` from the transportation theme of [Overture Maps](https://overturemaps.org/), release 2026-12-16.0, which is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. The published figures used on `/opsim/case` are linked beside each one on the page.

## The driver's seat

`public/data/drive.bin` is built by `scripts/build-drive.py`. The hills are the same [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) as the island above. The road, streets, land cover, stops and signals are from [Overture Maps](https://overturemaps.org/), release 2026-12-16.0, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL; some building outlines there come from Google Open Buildings and Microsoft. Woods, fields and towns are Overture's land cover, from [ESA WorldCover](https://esa-worldcover.org/) 2020, CC BY 4.0, which contains modified Copernicus Sentinel data. The one trip is a recording from the bus's own tracker with its plate and date left out. It is drawn with [three.js](https://threejs.org/), MIT. Trees, signs, shop fronts and people are drawn in this project's own code.

## The walk to the bus

`/study/walk` and its sheet on the USDOT site measure with [City Hub](https://hub.nonarkara.org)'s own code ([source](https://github.com/Nonarkara/city-hub), MIT), run by `scripts/build-walk.mts`. Streets, buildings, water and subdistricts are from [Overture Maps](https://overturemaps.org/), release 2026-12-16.0, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL; 63% of the building outlines were traced by a machine (Microsoft and Google).

## The USDOT ticket

The square code on the ticket is drawn with [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, MIT. The two photographs of the Las Vegas bus are by Eric Fischer and Sean MacEntee, both CC BY 2.0, and are credited beside each picture.

## Everything else

Map tiles, tracker feeds, timetables, flight fixtures, and photographs elsewhere in the tree have their own owners. See the data-sources table in [README.md](README.md). Do not read this file as a licence for those materials.
