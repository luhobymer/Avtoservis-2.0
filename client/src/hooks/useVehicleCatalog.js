import { useEffect, useState } from 'react';
import { brandModelYears as staticVehicleData } from '../data/vehicleData';
import { getCatalog } from '../api/dao/carCatalogDao';

const CURRENT_YEAR = new Date().getFullYear();
const DEFAULT_START_YEAR = 1990;

const buildYears = (startYear, endYear) => {
  const start = Number.isFinite(Number(startYear)) ? Number(startYear) : DEFAULT_START_YEAR;
  const end = Number.isFinite(Number(endYear))
    ? Math.min(Number(endYear), CURRENT_YEAR)
    : CURRENT_YEAR;
  if (end < start) return [];
  return Array.from({ length: end - start + 1 }, (_, i) => end - i);
};

const transformCatalog = (brands) => {
  const result = {};
  (brands || []).forEach((brand) => {
    const brandName = brand?.name;
    if (!brandName) return;
    const models = {};
    (brand.models || []).forEach((model) => {
      if (!model?.name) return;
      models[model.name] = buildYears(model.start_year, model.end_year);
    });
    if (Object.keys(models).length > 0) {
      result[brandName] = models;
    }
  });
  return result;
};

let catalogPromise = null;
const loadCatalog = () => {
  if (!catalogPromise) {
    catalogPromise = getCatalog()
      .then(transformCatalog)
      .catch(() => null);
  }
  return catalogPromise;
};

// Повертає { [brand]: { [model]: [years...] } } — з БД, якщо доступно, інакше статичний vehicleData.js
export const useVehicleCatalog = () => {
  const [data, setData] = useState(staticVehicleData);

  useEffect(() => {
    let alive = true;
    loadCatalog().then((catalog) => {
      if (alive && catalog && Object.keys(catalog).length > 0) {
        setData(catalog);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  return data;
};
