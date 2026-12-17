# tsputnik

Карта интернет-цензуры в России по регионам, операторам и городам на открытых данных [OONI](https://ooni.org/), [IODA](https://ioda.inetintel.cc.gatech.edu/), [Censored Planet](https://censoredplanet.org/) и [RIPE Atlas](https://atlas.ripe.net/).

## Разделы

- **Карта** — хороплет по регионам: доля аномалий OONI или падение связности IODA. Слайдер по неделям с 2021 года, слои зондов RIPE Atlas и серверов Censored Planet, разбивка до операторов и городов.
- **Сейчас** — статус сервисов за 30 дней по стране и регионам.
- **Что блокируют** — мессенджеры, средства обхода, категории сайтов, недоступные домены.
- **ТСПУ** — устройство, нагрузка, приёмы и инструменты обхода.
- **Методика** — источники данных.

## Структура

```
etl/     Python + uv: загрузка открытых данных в статичный JSON
web/     Vite + React + TypeScript: карта на D3-geo
data/    источники фактов про ТСПУ и обход
```

## Запуск

```sh
cd etl && uv run tsputnik-etl            # данные; шаги: geo ioda operators ooni cp atlas
cd web && npm install && npm run dev     # сайт
```

ETL кэширует загрузки в `etl/.cache`, JSON пишется в `web/public/data`.

## Лицензии

Код — MIT. Данные — см. [DATA_LICENSE.md](DATA_LICENSE.md).
