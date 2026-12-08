# Data in this folder

`earth.hbin` and `earth.json` are built by `scripts/earth/bake.ts` from these sources. The source
files are not kept in the repository.

| Source | Used for | Licence |
| --- | --- | --- |
| [Natural Earth](https://www.naturalearthdata.com/) 1:50m land, lakes, rivers, geography regions and marine areas | Coasts, lakes, rivers, geographic names | Public domain |
| NOAA National Centers for Environmental Information, [ETOPO1 Global Relief Model](https://www.ncei.noaa.gov/products/etopo-global-relief-model), served by NOAA CoastWatch ERDDAP (`etopo180`) | Height and sea depth | Public domain (US government work) |
| Beck, H. E., McVicar, T. R., Vergopolan, N., Berg, A., Lutsko, N. J., Dufour, A., Zeng, Z., Jiang, X., van Dijk, A. I. J. M., Miralles, D. G. (2023). High-resolution (1 km) Koppen-Geiger maps for 1901-2099 based on constrained CMIP6 projections. Scientific Data 10, 724. [Data](https://doi.org/10.6084/m9.figshare.21789074) | Climate classes, monthly temperature and rain (1901-1930) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Changes made: resampled to a 0.25 degree grid, temperature adjusted for local height, shapes
simplified, and combined into game layers.

Where wild crops and animals grew, and where the ore and fuel fields are
(`scripts/earth/deposits.ts`), is hand-written and approximate. Fertility, disease pressure and
biomes are derived by the bake script. None of it is a scientific dataset.
