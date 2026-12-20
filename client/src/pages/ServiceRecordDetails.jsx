import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuth from '../context/useAuth';
import * as vehiclesDao from '../api/dao/vehiclesDao';
import * as serviceRecordsDao from '../api/dao/serviceRecordsDao';
import * as servicesDao from '../api/dao/servicesDao';
import { getCurrent as getCurrentMechanic } from '../api/dao/mechanicsDao';
import { listMechanicServices, createMechanicService } from '../api/dao/mechanicServicesDao';
import { listServiceCategories } from '../api/dao/serviceCategoriesDao';
import { resolveUrl } from '../config/api';
import {
  Container,
  Typography,
  TextField,
  Button,
  Paper,
  Grid,
  CircularProgress,
  Alert,
  Box,
  Divider,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  InputAdornment,
  Autocomplete,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Snackbar,
  useMediaQuery,
  useTheme
} from '@mui/material';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { uk } from 'date-fns/locale';
import AddIcon from '@mui/icons-material/Add';

const normalizeVehicleOption = (v) => ({
  id: v.id || v.vin,
  vin: v.vin,
  make: v.make || v.brand || '',
  model: v.model || '',
  licensePlate: v.licensePlate || v.license_plate || '',
  mileage: v.mileage !== undefined && v.mileage !== null && v.mileage !== '' ? v.mileage : null,
  userId: v.UserId || v.user_id || v.userId || null
});

const mergeVehiclesUnique = (...lists) => {
  const seen = new Set();
  const result = [];
  for (const list of lists) {
    for (const item of Array.isArray(list) ? list : []) {
      const normalized = normalizeVehicleOption(item);
      const key = normalized.vin || normalized.id;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push(normalized);
    }
  }
  return result;
};

const formatServicePrice = (service) => {
  if (service?.price_text) return String(service.price_text);
  if (service?.price != null) return `${service.price} грн`;
  return '';
};

const normalizePartsList = (rawParts) => {
  let list = rawParts;
  if (typeof list === 'string' && list.trim()) {
    try {
      list = JSON.parse(list);
    } catch (err) {
      void err;
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && (p.name || typeof p === 'string'))
    .map((p, idx) =>
      typeof p === 'string'
        ? { id: `part-${idx}-${Date.now()}`, name: p, quantity: 1, notes: '', purchased_by: 'owner' }
        : {
            id: p.id || `part-${idx}-${Date.now()}`,
            name: String(p.name || ''),
            quantity: p.quantity != null ? p.quantity : 1,
            notes: p.notes || '',
            purchased_by: p.purchased_by || 'owner'
          }
    );
};

const ServiceRecordDetails = ({ isNew = false }) => {
  const { t } = useTranslation();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const { isMaster, isAdmin, user } = useAuth();
  const isMasterUser =
    typeof isMaster === 'function'
      ? isMaster()
      : typeof isAdmin === 'function'
        ? isAdmin()
        : false;
  const isNewRecord = Boolean(isNew) || id === 'new' || id === 'add';
  const returnTo = location.state?.returnTo || '/service-records';

  const [loading, setLoading] = useState(!isNewRecord);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoaded, setVehiclesLoaded] = useState(false);

  const [mechanics, setMechanics] = useState([]);
  const [selectedMechanicId, setSelectedMechanicId] = useState('');
  const [services, setServices] = useState([]);
  const [serviceCategoryId, setServiceCategoryId] = useState('');
  const [serviceSelectOpen, setServiceSelectOpen] = useState(false);
  const [servicesConfirmed, setServicesConfirmed] = useState(false);
  const [pendingServiceTypeMatch, setPendingServiceTypeMatch] = useState('');

  const [addServiceDialogOpen, setAddServiceDialogOpen] = useState(false);
  const [addServiceSaving, setAddServiceSaving] = useState(false);
  const [addServiceError, setAddServiceError] = useState('');
  const [addServiceForm, setAddServiceForm] = useState({
    name: '',
    price: '',
    duration: '',
    category_id: ''
  });
  const [addServiceCategories, setAddServiceCategories] = useState([]);

  const [parts, setParts] = useState([]);
  const [newPart, setNewPart] = useState({ name: '', quantity: 1, notes: '' });

  const [formData, setFormData] = useState({
    vehicle_vin: '',
    service_id: null,
    service_ids: [],
    serviceType: '',
    description: '',
    mileage: '',
    serviceDate: new Date(),
    performedBy: '',
    cost: ''
  });

  const normalizeCategoryLabel = useCallback(
    (value) =>
      String(value || '')
        .toLowerCase()
        .replace(/[^a-zа-яіїєґ0-9\s]+/giu, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    []
  );

  const canonicalCategoryLabel = useCallback(
    (value) => {
      const normalized = normalizeCategoryLabel(value);
      if (!normalized) return t('services.noCategory', 'Без категорії');
      if (normalized.includes('діагност')) return 'Діагностика';
      if (normalized.includes('двигун')) return 'Двигун';
      if (normalized.includes('зчеп')) return 'Зчеплення';
      if (normalized.includes('гальм')) return 'Гальмівна система';
      if (normalized.includes('охолод')) return 'Система охолодження';
      if (normalized.includes('запал')) return 'Система запалювання';
      if (normalized.includes('вихлоп') || normalized.includes('глуш')) return 'Вихлопна система';
      if (normalized.includes('електр')) return 'Автоелектрика';
      if (normalized.includes('підвіск') || normalized.includes('рульов')) return 'Підвіска та рульове';
      if (normalized.includes('трансм')) return 'Трансмісія';
      if (normalized.includes('клімат') || normalized.includes('кондиц')) return 'Кліматична система';
      if (normalized.includes('то') || normalized.includes('обслугов')) return 'Планове ТО';
      return String(value || '').trim();
    },
    [normalizeCategoryLabel, t]
  );

  const normalizeServiceLabel = useCallback(
    (value) =>
      String(value || '')
        .toLowerCase()
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\b(v6|v8|8кл|16кл|4\s*цил|6\s*цил|8\s*цил|бенз|дизель)\b/giu, ' ')
        .replace(/[^a-zа-яіїєґ0-9\s]+/giu, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    []
  );

  const enrichServicesWithCategories = useCallback((rawServices, categoriesList) => {
    const categoryById = new Map();
    for (const cat of Array.isArray(categoriesList) ? categoriesList : []) {
      if (cat?.id != null) {
        categoryById.set(String(cat.id), cat.name || '');
      }
    }
    return (Array.isArray(rawServices) ? rawServices : []).map((s) => {
      if (s?.category?.name || s?.category_name || s?.categoryName) return s;
      const catId = s?.category_id != null ? String(s.category_id) : '';
      const catName = catId ? categoryById.get(catId) || '' : '';
      return {
        ...s,
        category_name: catName || s?.category_name || '',
        category: catName ? { id: catId, name: catName } : s?.category || null
      };
    });
  }, []);

  useEffect(() => {
    let alive = true;
    const loadCategories = async () => {
      try {
        const rows = await listServiceCategories();
        if (!alive) return;
        setAddServiceCategories(Array.isArray(rows) ? rows : []);
      } catch (_) {
        if (!alive) return;
        setAddServiceCategories([]);
      }
    };
    loadCategories();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;

    const loadMechanics = async () => {
      try {
        if (isMasterUser) {
          const current = await getCurrentMechanic().catch(() => null);
          if (!alive) return;
          if (current?.id) {
            setMechanics([current]);
            setSelectedMechanicId(String(current.id));
          } else {
            setMechanics([]);
          }
          return;
        }

        const token = localStorage.getItem('auth_token');
        if (!token) {
          if (alive) setMechanics([]);
          return;
        }
        const res = await fetch(resolveUrl('/api/relationships/mechanics'), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok) {
          if (alive) setMechanics([]);
          return;
        }
        const data = await res.json();
        const accepted = (Array.isArray(data) ? data : [])
          .filter((m) => String(m?.status || '').toLowerCase() === 'accepted')
          .map((m) => ({
            id: m.mechanic_id,
            fullName: m.name || m.email || m.mechanic_id,
            ...m
          }));
        if (alive) setMechanics(accepted);
      } catch (_) {
        if (alive) setMechanics([]);
      }
    };

    loadMechanics();
    return () => {
      alive = false;
    };
  }, [isMasterUser]);

  useEffect(() => {
    let alive = true;

    const loadServices = async () => {
      try {
        if (selectedMechanicId) {
          const rows = await listMechanicServices(selectedMechanicId, { enabled: isNewRecord });
          if (!alive) return;
          const safeRows = Array.isArray(rows) ? rows : [];
          if (safeRows.length > 0) {
            setServices(enrichServicesWithCategories(safeRows, addServiceCategories));
            return;
          }
        }

        const catalogRows = await servicesDao.list().catch(() => []);
        if (!alive) return;
        setServices(enrichServicesWithCategories(catalogRows, addServiceCategories));
      } catch (err) {
        console.error('Failed to load services:', err);
        if (!alive) return;
        try {
          const catalogRows = await servicesDao.list().catch(() => []);
          if (alive) {
            setServices(enrichServicesWithCategories(catalogRows, addServiceCategories));
          }
        } catch (_) {
          if (alive) setServices([]);
        }
      }
    };

    loadServices();
    return () => {
      alive = false;
    };
  }, [selectedMechanicId, isNewRecord, addServiceCategories, enrichServicesWithCategories]);

  useEffect(() => {
    let alive = true;

    const loadData = async () => {
      try {
        setError(null);
        const urlParams = new URLSearchParams(location.search);
        const urlVehicleVin = urlParams.get('vehicle_vin') || '';

        const [ownedList, servicedList] = await Promise.all([
          vehiclesDao.list().catch(() => []),
          isMasterUser ? vehiclesDao.list({ serviced: true }).catch(() => []) : Promise.resolve([])
        ]);

        let mergedVehicles = mergeVehiclesUnique(servicedList, ownedList);

        if (isNewRecord) {
          if (urlVehicleVin && !mergedVehicles.some((v) => v.vin === urlVehicleVin)) {
            try {
              const singleVehicle = await vehiclesDao.getById(urlVehicleVin);
              if (singleVehicle) {
                mergedVehicles = mergeVehiclesUnique([singleVehicle], mergedVehicles);
              }
            } catch (err) {
              console.warn('[WARNING] Не вдалося завантажити деталі автомобіля за VIN:', err);
            }
          }

          if (!alive) return;
          setVehicles(mergedVehicles);
          setVehiclesLoaded(true);

          const defaultPerformedBy = isMasterUser ? user?.name || user?.email || '' : '';
          if (urlVehicleVin) {
            const matchedVeh = mergedVehicles.find((v) => v.vin === urlVehicleVin);
            setFormData((prev) => ({
              ...prev,
              vehicle_vin: urlVehicleVin,
              mileage:
                matchedVeh?.mileage !== undefined && matchedVeh?.mileage !== null
                  ? matchedVeh.mileage
                  : prev.mileage,
              performedBy: prev.performedBy || defaultPerformedBy
            }));
          } else if (mergedVehicles.length > 0) {
            const firstVeh = mergedVehicles[0];
            setFormData((prev) => ({
              ...prev,
              vehicle_vin: prev.vehicle_vin || firstVeh.vin,
              mileage:
                prev.mileage !== '' && prev.mileage != null
                  ? prev.mileage
                  : firstVeh.mileage !== undefined && firstVeh.mileage !== null
                    ? firstVeh.mileage
                    : '',
              performedBy: prev.performedBy || defaultPerformedBy
            }));
          } else {
            setFormData((prev) => ({
              ...prev,
              performedBy: prev.performedBy || defaultPerformedBy
            }));
          }
          setLoading(false);
          return;
        }

        const record = await serviceRecordsDao.getById(id);
        let targetVehicle = mergedVehicles.find(
          (v) =>
            (record.vehicleId && String(v.id) === String(record.vehicleId)) ||
            (record.vehicleVin && v.vin === record.vehicleVin)
        );

        if (!targetVehicle && record.vehicleVin) {
          try {
            const fetchedVehicle = await vehiclesDao.getById(record.vehicleVin);
            if (fetchedVehicle) {
              mergedVehicles = mergeVehiclesUnique([fetchedVehicle], mergedVehicles);
              targetVehicle = mergedVehicles.find((v) => v.vin === fetchedVehicle.vin) || null;
            }
          } catch (err) {
            console.warn('[WARNING] Не вдалося завантажити авто сервісного запису:', err);
          }
        }

        if (!targetVehicle && record.Vehicle && (record.vehicleId || record.vehicleVin)) {
          const fallbackVehicle = {
            id: record.vehicleId || record.vehicleVin,
            vin: record.vehicleVin || record.Vehicle.vin || String(record.vehicleId),
            make: record.Vehicle.make || record.Vehicle.brand || '',
            model: record.Vehicle.model || '',
            licensePlate: record.Vehicle.licensePlate || record.Vehicle.license_plate || '',
            mileage: record.Vehicle.mileage ?? null
          };
          mergedVehicles = mergeVehiclesUnique([fallbackVehicle], mergedVehicles);
          targetVehicle = mergedVehicles[0] || null;
        }

        if (!alive) return;
        const recordServiceType = record.serviceName || record.serviceType || '';
        setVehicles(mergedVehicles);
        setVehiclesLoaded(true);
        setParts(normalizePartsList(record.parts));
        setPendingServiceTypeMatch(recordServiceType);
        setFormData({
          vehicle_vin: targetVehicle?.vin || record.vehicleVin || '',
          service_id: record.serviceId || null,
          service_ids: record.serviceId ? [String(record.serviceId)] : [],
          serviceType: recordServiceType,
          description: record.description || '',
          mileage:
            record.mileage !== undefined && record.mileage !== null
              ? record.mileage
              : (targetVehicle?.mileage ?? ''),
          serviceDate: record.serviceDate ? new Date(record.serviceDate) : new Date(),
          performedBy:
            record.performedBy ||
            record.performed_by ||
            (isMasterUser ? user?.name || user?.email || '' : ''),
          cost: record.cost ?? ''
        });
      } catch (err) {
        if (!alive) return;
        setVehiclesLoaded(true);
        setError(
          err?.message ||
            t('errors.failedToLoadServiceRecord', 'Не вдалося завантажити запис про обслуговування')
        );
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      alive = false;
    };
  }, [id, isMasterUser, isNewRecord, location.search, t, user?.email, user?.name]);

  const serviceOptions = useMemo(() => {
    const grouped = new Map();
    for (const s of services || []) {
      const rawCategoryName =
        (s?.category && s.category.name) ||
        s?.category_name ||
        s?.categoryName ||
        t('services.noCategory', 'Без категорії');
      const categoryName = canonicalCategoryLabel(rawCategoryName);
      const categoryKey = normalizeCategoryLabel(categoryName) || '__none__';
      const serviceName = String(s?.name || '').trim();
      if (!serviceName) continue;
      if (!grouped.has(categoryKey)) grouped.set(categoryKey, []);
      grouped.get(categoryKey).push({
        ...s,
        category_key: categoryKey,
        category_name: categoryName,
        display_name: serviceName
      });
    }

    const result = [];
    for (const [categoryKey, rows] of grouped.entries()) {
      const sortedRows = [...rows].sort(
        (a, b) => String(a.display_name || '').length - String(b.display_name || '').length
      );
      const seen = [];
      for (const row of sortedRows) {
        const normalized = normalizeServiceLabel(row.display_name);
        if (!normalized) continue;
        const alreadySeen = seen.some((saved) => {
          if (saved === normalized) return true;
          if (saved.includes(normalized) && saved.length - normalized.length <= 8) return true;
          if (normalized.includes(saved) && normalized.length - saved.length <= 8) return true;
          return false;
        });
        if (alreadySeen) continue;
        seen.push(normalized);
        result.push({ ...row, category_key: categoryKey });
      }
    }
    return result;
  }, [canonicalCategoryLabel, normalizeCategoryLabel, normalizeServiceLabel, services, t]);

  const serviceCategories = useMemo(() => {
    const map = new Map();
    for (const option of serviceOptions) {
      if (!map.has(option.category_key)) {
        map.set(option.category_key, {
          id: option.category_key,
          name: option.category_name || t('services.noCategory', 'Без категорії')
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [serviceOptions, t]);

  // Match existing record's serviceType against loaded service options
  useEffect(() => {
    if (!pendingServiceTypeMatch || serviceOptions.length === 0) return;
    const rawNames = String(pendingServiceTypeMatch)
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    if (rawNames.length === 0) {
      setPendingServiceTypeMatch('');
      return;
    }

    const matched = serviceOptions.filter((option) =>
      rawNames.includes(String(option.display_name || option.name || '').trim().toLowerCase())
    );

    if (matched.length > 0) {
      const matchedIds = matched.map((m) => String(m.id));
      setFormData((prev) => ({
        ...prev,
        service_id: matchedIds[0] || prev.service_id,
        service_ids: matchedIds
      }));
      setServiceCategoryId(String(matched[0].category_key || '__none__'));
      setServicesConfirmed(true);
    }
    setPendingServiceTypeMatch('');
  }, [pendingServiceTypeMatch, serviceOptions]);

  useEffect(() => {
    if (!services || services.length === 0) {
      setServiceCategoryId('');
      return;
    }
    const selectedServiceId =
      formData.service_ids && formData.service_ids.length > 0
        ? formData.service_ids[0]
        : formData.service_id;
    const selectedService = selectedServiceId
      ? serviceOptions.find((s) => String(s.id) === String(selectedServiceId))
      : null;

    if (selectedService) {
      const selectedCategory = selectedService.category_key || '__none__';
      if (serviceCategoryId !== String(selectedCategory)) {
        setServiceCategoryId(String(selectedCategory));
      }
      return;
    }

    if (!serviceCategoryId && serviceCategories.length > 0 && isNewRecord) {
      setServiceCategoryId(String(serviceCategories[0].id));
    }
  }, [
    serviceOptions,
    formData.service_id,
    formData.service_ids,
    serviceCategories,
    serviceCategoryId,
    isNewRecord,
    services
  ]);

  const filteredServices = useMemo(() => {
    if (!serviceCategoryId) return [];
    return serviceOptions.filter(
      (s) => String(s?.category_key || '__none__') === String(serviceCategoryId)
    );
  }, [serviceOptions, serviceCategoryId]);

  const selectedCategory = useMemo(
    () => serviceCategories.find((cat) => String(cat.id) === String(serviceCategoryId)) || null,
    [serviceCategories, serviceCategoryId]
  );

  const selectedServices = useMemo(() => {
    const ids = new Set((formData.service_ids || []).map((sid) => String(sid)));
    return serviceOptions.filter((service) => ids.has(String(service.id)));
  }, [serviceOptions, formData.service_ids]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value
    }));
  };

  const handleVehicleChange = (e) => {
    const selectedVin = e.target.value;
    const selectedVeh = vehicles.find((v) => v.vin === selectedVin);
    setFormData((prev) => ({
      ...prev,
      vehicle_vin: selectedVin,
      mileage:
        selectedVeh?.mileage !== undefined && selectedVeh?.mileage !== null
          ? selectedVeh.mileage
          : prev.mileage
    }));
  };

  const handleMechanicChange = (e) => {
    const nextMechanicId = String(e.target.value || '');
    setSelectedMechanicId(nextMechanicId);
    const chosen = mechanics.find((m) => String(m.id) === nextMechanicId);
    setFormData((prev) => ({
      ...prev,
      service_id: null,
      service_ids: [],
      performedBy: chosen?.fullName || prev.performedBy
    }));
    setServicesConfirmed(false);
  };

  const handleDateChange = (date) => {
    setFormData((prev) => ({
      ...prev,
      serviceDate: date
    }));
  };

  const handleServiceChange = (value) => {
    const selectedIds = Array.isArray(value)
      ? value.map((v) => String(v)).filter(Boolean)
      : value
        ? [String(value)]
        : [];
    const matchedServices = serviceOptions.filter((s) => selectedIds.includes(String(s.id)));
    const selectedPrice = matchedServices
      .map((s) => Number(s.price ?? s.base_price ?? s.basePrice ?? 0))
      .filter((n) => Number.isFinite(n))
      .reduce((a, b) => a + b, 0);
    const serviceType = matchedServices
      .map((s) => s.display_name || s.name)
      .filter(Boolean)
      .join(', ');

    setFormData((prev) => ({
      ...prev,
      service_ids: selectedIds,
      service_id: selectedIds[0] || null,
      serviceType: serviceType || (selectedIds.length === 0 ? '' : prev.serviceType),
      cost: selectedIds.length > 0 ? String(selectedPrice || '') : prev.cost
    }));
    setServicesConfirmed(false);
  };

  const handleClearServices = () => {
    handleServiceChange([]);
  };

  const handleDoneServices = () => {
    setServiceSelectOpen(false);
  };

  const handleConfirmServices = () => {
    const hasSelection =
      (formData.service_ids && formData.service_ids.length > 0) || Boolean(formData.service_id);
    if (!hasSelection) return;
    setServicesConfirmed(true);
    setServiceSelectOpen(false);
  };

  const handleOpenAddService = () => {
    setAddServiceError('');
    setAddServiceForm({ name: '', price: '', duration: '', category_id: '' });
    setAddServiceDialogOpen(true);
  };

  const handleCreateService = async () => {
    if (!selectedMechanicId) {
      setAddServiceError(t('appointment.mechanicRequired', 'Оберіть майстра'));
      return;
    }
    const name = String(addServiceForm.name || '').trim();
    if (!name) {
      setAddServiceError(t('services.nameRequired', "Назва послуги обов'язкова"));
      return;
    }
    setAddServiceSaving(true);
    setAddServiceError('');
    try {
      const payload = {
        name,
        price: addServiceForm.price !== '' ? Number(addServiceForm.price) : null,
        duration: addServiceForm.duration !== '' ? Number(addServiceForm.duration) : null,
        category_id: addServiceForm.category_id || null
      };
      const created = await createMechanicService(selectedMechanicId, payload);
      const createdId = created?.service_id || created?.serviceId || created?.id;

      const rows = await listMechanicServices(selectedMechanicId, { enabled: isNewRecord });
      const safeRows = Array.isArray(rows) ? rows : [];
      setServices(enrichServicesWithCategories(safeRows, addServiceCategories));

      if (createdId) {
        const nextId = String(createdId);
        const nextPrice = addServiceForm.price !== '' ? String(Number(addServiceForm.price)) : '';
        setFormData((prev) => ({
          ...prev,
          service_id: nextId,
          service_ids: [nextId],
          serviceType: name,
          cost: nextPrice || prev.cost
        }));
      }
      setAddServiceDialogOpen(false);
    } catch (err) {
      setAddServiceError(err?.message || t('common.error', 'Помилка'));
    } finally {
      setAddServiceSaving(false);
    }
  };

  const handleAddPart = () => {
    if (!String(newPart.name || '').trim()) return;
    setParts((prev) => [
      ...prev,
      {
        id: Date.now(),
        name: String(newPart.name).trim(),
        quantity: Number(newPart.quantity) > 0 ? Number(newPart.quantity) : 1,
        notes: String(newPart.notes || '').trim(),
        purchased_by: 'owner'
      }
    ]);
    setNewPart({ name: '', quantity: 1, notes: '' });
  };

  const handleRemovePart = (partId) => {
    setParts((prev) => prev.filter((p) => p.id !== partId));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      if (!formData.vehicle_vin) {
        setError(t('errors.vehicleRequired', 'Необхідно вибрати автомобіль'));
        setSaving(false);
        return;
      }

      const vehicle = vehicles.find((v) => v.vin === formData.vehicle_vin);
      if (!vehicle?.id) {
        setError(t('vehicle.notFound', 'Автомобіль не знайдено'));
        setSaving(false);
        return;
      }

      const effectiveServiceType =
        selectedServices.length > 0
          ? selectedServices
              .map((s) => s.display_name || s.name)
              .filter(Boolean)
              .join(', ')
          : String(formData.serviceType || '').trim();

      if (!effectiveServiceType) {
        setError(t('errors.serviceRequired', 'Оберіть послугу'));
        setSaving(false);
        return;
      }

      const dateObj =
        formData.serviceDate instanceof Date && !Number.isNaN(formData.serviceDate.getTime())
          ? formData.serviceDate
          : new Date();

      const servicePayload = {
        vehicle_id: vehicle.id,
        user_id: vehicle.userId || undefined,
        service_type: effectiveServiceType,
        description: formData.description,
        mileage: parseInt(formData.mileage, 10) || 0,
        service_date: dateObj.toISOString(),
        performed_by: formData.performedBy,
        cost: parseFloat(formData.cost) || 0,
        parts: parts.map((p) => ({
          name: p.name,
          quantity: Number(p.quantity) || 1,
          notes: p.notes || '',
          purchased_by: p.purchased_by || 'owner'
        }))
      };

      if (isNewRecord) {
        await serviceRecordsDao.create(servicePayload);
      } else {
        await serviceRecordsDao.update(id, servicePayload);
      }

      setSuccess(true);
      setTimeout(() => navigate(returnTo), 1200);
    } catch (err) {
      console.error('[ERROR] Помилка збереження запису:', err.response?.data || err);
      setError(
        err?.response?.data?.msg ||
          err?.message ||
          t('errors.failedToSaveServiceRecord', 'Не вдалося зберегти запис про обслуговування')
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Container sx={{ mt: 4, display: 'flex', justifyContent: 'center' }}>
        <CircularProgress />
      </Container>
    );
  }

  return (
    <>
      <Snackbar
        open={success}
        autoHideDuration={1500}
        onClose={() => setSuccess(false)}
        message={t('common.saved', 'Збережено')}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      />
      <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
        <Paper elevation={3} sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Typography variant={isMobile ? 'h5' : 'h4'}>
              {isNewRecord ? t('serviceRecord.add') : t('common.edit')}
            </Typography>
          </Box>
          <Divider sx={{ mb: 3 }} />

          {error && (
            <Alert severity="error" sx={{ mb: 3 }}>
              {error}
            </Alert>
          )}

          {vehiclesLoaded && vehicles.length === 0 && (
            <Alert severity="warning" sx={{ mb: 3 }}>
              {t('vehicle.noVehicles', 'У вас немає доданих автомобілів. Спочатку додайте автомобіль.')}
            </Alert>
          )}

          <Box component="form" onSubmit={handleSubmit}>
            <Grid container spacing={3}>
              <Grid item xs={12}>
                <FormControl fullWidth required>
                  <InputLabel id="vehicle-label">{t('vehicle.title')}</InputLabel>
                  <Select
                    labelId="vehicle-label"
                    id="vehicle_vin"
                    name="vehicle_vin"
                    value={
                      vehicles.some((v) => v.vin === formData.vehicle_vin)
                        ? formData.vehicle_vin
                        : vehiclesLoaded
                          ? formData.vehicle_vin
                          : ''
                    }
                    onChange={handleVehicleChange}
                    label={t('vehicle.title')}
                    disabled={!isNewRecord}
                    error={
                      vehiclesLoaded &&
                      Boolean(formData.vehicle_vin) &&
                      !vehicles.some((v) => v.vin === formData.vehicle_vin)
                    }
                  >
                    {vehiclesLoaded &&
                      formData.vehicle_vin &&
                      !vehicles.some((v) => v.vin === formData.vehicle_vin) && (
                        <MenuItem disabled value={formData.vehicle_vin} style={{ color: 'red' }}>
                          {t('vehicle.notFound', 'Автомобіль не знайдено')}
                        </MenuItem>
                      )}
                    {vehicles.map((vehicle) => (
                      <MenuItem key={vehicle.vin} value={vehicle.vin}>
                        {vehicle.make} {vehicle.model}
                        {vehicle.licensePlate ? ` (${vehicle.licensePlate})` : vehicle.vin ? ` (${vehicle.vin})` : ''}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>

              {!isMasterUser && mechanics.length > 0 && (
                <Grid item xs={12} sm={6}>
                  <FormControl fullWidth>
                    <InputLabel id="service-record-mechanic-label">
                      {t('appointment.mechanic', 'Механік')}
                    </InputLabel>
                    <Select
                      labelId="service-record-mechanic-label"
                      value={selectedMechanicId}
                      label={t('appointment.mechanic', 'Механік')}
                      onChange={handleMechanicChange}
                    >
                      <MenuItem value="">
                        <em>{t('common.notSpecified', 'Не вказано')}</em>
                      </MenuItem>
                      {mechanics.map((mechanic) => (
                        <MenuItem key={mechanic.id} value={String(mechanic.id)}>
                          {mechanic.fullName || mechanic.email}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>
              )}

              <Grid item xs={12} sm={6}>
                <Autocomplete
                  id="service_category"
                  disabled={services.length === 0}
                  options={serviceCategories}
                  value={selectedCategory}
                  noOptionsText={t('common.noResults', 'Нічого не знайдено')}
                  onChange={(_, nextCategory) => {
                    setServiceCategoryId(nextCategory ? String(nextCategory.id) : '');
                    setFormData((prev) => ({
                      ...prev,
                      service_id: null,
                      service_ids: []
                    }));
                    setServiceSelectOpen(false);
                    setServicesConfirmed(false);
                  }}
                  isOptionEqualToValue={(option, value) => String(option.id) === String(value.id)}
                  getOptionLabel={(option) => String(option?.name || '')}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label={t('services.category', 'Категорія')}
                      required={selectedServices.length === 0 && !formData.serviceType}
                      placeholder={t('common.search', 'Пошук')}
                    />
                  )}
                />
              </Grid>

              <Grid item xs={12} sm={6}>
                <Autocomplete
                  id="service_ids"
                  multiple
                  open={serviceSelectOpen}
                  disableCloseOnSelect
                  options={filteredServices}
                  value={selectedServices}
                  disabled={!serviceCategoryId}
                  noOptionsText={t('common.noResults', 'Нічого не знайдено')}
                  onOpen={() => setServiceSelectOpen(true)}
                  onClose={() => setServiceSelectOpen(false)}
                  onChange={(_, values) => handleServiceChange(values.map((service) => String(service.id)))}
                  isOptionEqualToValue={(option, value) => String(option.id) === String(value.id)}
                  PaperComponent={(props) => (
                    <Paper {...props}>
                      {props.children}
                      <Box
                        sx={{
                          display: 'flex',
                          gap: 1,
                          flexWrap: 'wrap',
                          p: 1,
                          borderTop: (currentTheme) => `1px solid ${currentTheme.palette.divider}`,
                          position: 'sticky',
                          bottom: 0,
                          backgroundColor: 'background.paper',
                          zIndex: 1
                        }}
                      >
                        <Button
                          size="small"
                          variant="outlined"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={handleClearServices}
                          disabled={(formData.service_ids || []).length === 0}
                        >
                          {t('common.clear', 'Очистити')}
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={handleDoneServices}
                        >
                          {t('common.done', 'Готово')}
                        </Button>
                        <Button
                          size="small"
                          variant="contained"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={handleConfirmServices}
                          disabled={(formData.service_ids || []).length === 0}
                        >
                          {servicesConfirmed
                            ? t('appointment.servicesConfirmed', 'Послуги підтверджено')
                            : t('appointment.confirmServices', 'Підтвердити вибір послуг')}
                        </Button>
                      </Box>
                    </Paper>
                  )}
                  getOptionLabel={(option) =>
                    `${option?.display_name || option?.name || ''}${formatServicePrice(option) ? ` ${formatServicePrice(option)}` : ''}`
                  }
                  renderTags={(value, getTagProps) =>
                    value.map((option, index) => (
                      <Chip
                        label={option?.display_name || option?.name || option?.id}
                        size="small"
                        {...getTagProps({ index })}
                        key={option?.id || index}
                      />
                    ))
                  }
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label={t('serviceRecord.serviceType', 'Тип обслуговування')}
                      placeholder={t('common.search', 'Пошук')}
                      helperText={
                        selectedServices.length === 0 && formData.serviceType
                          ? formData.serviceType
                          : t('appointment.selectedServicesCount', {
                              defaultValue: 'Обрано: {{count}}',
                              count: (formData.service_ids || []).length
                            })
                      }
                    />
                  )}
                />
              </Grid>

              {isMasterUser && selectedMechanicId && (
                <Grid item xs={12}>
                  <Button
                    variant="text"
                    size="small"
                    onClick={handleOpenAddService}
                  >
                    {t('services.add', 'Додати послугу')}
                  </Button>
                </Grid>
              )}

              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  type="number"
                  inputProps={{ inputMode: 'numeric', pattern: '[0-9]*', min: 0, step: 1 }}
                  label={t('services.price', 'Ціна')}
                  name="cost"
                  value={formData.cost}
                  onChange={handleChange}
                  InputProps={{
                    endAdornment: <InputAdornment position="end">грн</InputAdornment>
                  }}
                />
              </Grid>

              <Grid item xs={12} sm={6}>
                <TextField
                  required
                  fullWidth
                  type="number"
                  inputProps={{ inputMode: 'numeric', pattern: '[0-9]*', min: 0, step: 1 }}
                  label={t('serviceRecord.mileage', 'Пробіг')}
                  name="mileage"
                  value={formData.mileage}
                  onChange={handleChange}
                  InputProps={{
                    endAdornment: <InputAdornment position="end">km</InputAdornment>
                  }}
                />
              </Grid>

              <Grid item xs={12} sm={6}>
                <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={uk}>
                  <DateTimePicker
                    label={t('serviceRecord.serviceDate', 'Дата обслуговування')}
                    value={formData.serviceDate}
                    onChange={handleDateChange}
                    ampm={false}
                    format="dd.MM.yyyy HH:mm"
                    slotProps={{
                      textField: {
                        id: 'serviceDate',
                        fullWidth: true,
                        required: true
                      }
                    }}
                  />
                </LocalizationProvider>
              </Grid>

              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  label={t('serviceRecord.performedBy', 'Виконавець')}
                  name="performedBy"
                  value={formData.performedBy}
                  onChange={handleChange}
                />
              </Grid>

              <Grid item xs={12}>
                <TextField
                  fullWidth
                  multiline
                  rows={3}
                  label={t('appointment.notes', 'Примітки')}
                  name="description"
                  value={formData.description}
                  onChange={handleChange}
                />
              </Grid>

              <Grid item xs={12}>
                <Typography variant="h6" gutterBottom>
                  {t('parts.addParts', 'Додати свої запчастини')}
                </Typography>
                <Box
                  sx={{
                    display: 'flex',
                    gap: 1,
                    mb: 2,
                    alignItems: isMobile ? 'stretch' : 'center',
                    flexDirection: isMobile ? 'column' : 'row'
                  }}
                >
                  <TextField
                    label={t('parts.name', 'Назва')}
                    size={isMobile ? 'medium' : 'small'}
                    value={newPart.name}
                    onChange={(e) => setNewPart({ ...newPart, name: e.target.value })}
                    sx={{ flexGrow: 1 }}
                    fullWidth
                  />
                  <TextField
                    label={t('parts.qty', 'К-сть')}
                    size={isMobile ? 'medium' : 'small'}
                    type="number"
                    inputProps={{ inputMode: 'numeric', pattern: '[0-9]*', min: 1, step: 1 }}
                    value={newPart.quantity}
                    onChange={(e) => setNewPart({ ...newPart, quantity: e.target.value })}
                    sx={isMobile ? undefined : { width: 80 }}
                    fullWidth={isMobile}
                  />
                  <TextField
                    label={t('parts.notes', 'Примітки')}
                    size={isMobile ? 'medium' : 'small'}
                    value={newPart.notes}
                    onChange={(e) => setNewPart({ ...newPart, notes: e.target.value })}
                    fullWidth
                  />
                  {isMobile ? (
                    <Button
                      variant="contained"
                      onClick={handleAddPart}
                      disabled={!String(newPart.name || '').trim()}
                      startIcon={<AddIcon />}
                      size="large"
                    >
                      {t('common.add', 'Додати')}
                    </Button>
                  ) : (
                    <IconButton
                      color="primary"
                      onClick={handleAddPart}
                      disabled={!String(newPart.name || '').trim()}
                    >
                      <AddIcon />
                    </IconButton>
                  )}
                </Box>
                {parts.map((p) => (
                  <Chip
                    key={p.id}
                    label={`${p.name} (${p.quantity})${p.notes ? ` — ${p.notes}` : ''}`}
                    onDelete={() => handleRemovePart(p.id)}
                    sx={{ mr: 1, mb: 1 }}
                  />
                ))}
              </Grid>

              <Grid item xs={12}>
                <Box sx={{ display: 'flex', gap: 2, flexDirection: isMobile ? 'column' : 'row' }}>
                  <Button
                    type="submit"
                    variant="contained"
                    color="primary"
                    disabled={saving}
                    size="large"
                    fullWidth={isMobile}
                  >
                    {saving ? <CircularProgress size={24} /> : t('common.save')}
                  </Button>
                  <Button
                    component={Link}
                    to={returnTo}
                    variant="outlined"
                    size="large"
                    fullWidth={isMobile}
                  >
                    {t('common.cancel')}
                  </Button>
                </Box>
              </Grid>
            </Grid>
          </Box>
        </Paper>
      </Container>

      <Dialog open={addServiceDialogOpen} onClose={() => setAddServiceDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('services.add', 'Додати послугу')}</DialogTitle>
        <DialogContent>
          {addServiceError ? (
            <Alert severity="error" sx={{ mb: 2 }}>
              {addServiceError}
            </Alert>
          ) : null}
          <TextField
            fullWidth
            label={t('services.name', 'Назва')}
            value={addServiceForm.name}
            onChange={(e) => setAddServiceForm((prev) => ({ ...prev, name: e.target.value }))}
            margin="normal"
            required
          />
          <TextField
            fullWidth
            type="number"
            inputProps={{ inputMode: 'decimal' }}
            label={t('services.price', 'Ціна')}
            value={addServiceForm.price}
            onChange={(e) => setAddServiceForm((prev) => ({ ...prev, price: e.target.value }))}
            margin="normal"
          />
          <FormControl fullWidth margin="normal">
            <InputLabel id="add-service-category-label">
              {t('services.category', 'Категорія')}
            </InputLabel>
            <Select
              labelId="add-service-category-label"
              value={addServiceForm.category_id}
              label={t('services.category', 'Категорія')}
              onChange={(e) =>
                setAddServiceForm((prev) => ({ ...prev, category_id: e.target.value }))
              }
            >
              <MenuItem value="">
                {t('services.noCategory', 'Без категорії')}
              </MenuItem>
              {addServiceCategories.map((category) => (
                <MenuItem key={category.id} value={String(category.id)}>
                  {category.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            fullWidth
            type="number"
            inputProps={{ inputMode: 'numeric', min: 0, step: 1 }}
            label={t('services.duration', 'Час (хв)')}
            value={addServiceForm.duration}
            onChange={(e) => setAddServiceForm((prev) => ({ ...prev, duration: e.target.value }))}
            margin="normal"
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddServiceDialogOpen(false)} disabled={addServiceSaving}>
            {t('common.cancel', 'Скасувати')}
          </Button>
          <Button onClick={handleCreateService} variant="contained" disabled={addServiceSaving}>
            {t('common.add', 'Додати')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

export default ServiceRecordDetails;
