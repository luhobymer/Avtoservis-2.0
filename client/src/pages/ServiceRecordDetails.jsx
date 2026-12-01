import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuth from '../context/useAuth';
import * as vehiclesDao from '../api/dao/vehiclesDao';
import * as serviceRecordsDao from '../api/dao/serviceRecordsDao';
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
  InputAdornment
} from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';

const normalizeVehicleOption = (v) => ({
  id: v.id || v.vin,
  vin: v.vin,
  make: v.make || v.brand || '',
  model: v.model || '',
  licensePlate: v.licensePlate || v.license_plate || '',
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

const ServiceRecordDetails = ({ isNew = false }) => {
  const { t } = useTranslation();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { isMaster, isAdmin, user } = useAuth();
  const isMasterUser =
    typeof isMaster === 'function'
      ? isMaster()
      : typeof isAdmin === 'function'
        ? isAdmin()
        : false;
  const isNewRecord = Boolean(isNew) || id === 'new' || id === 'add';

  const [loading, setLoading] = useState(!isNewRecord);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoaded, setVehiclesLoaded] = useState(false);

  const [formData, setFormData] = useState({
    vehicle_vin: '',
    serviceType: '',
    description: '',
    mileage: '',
    serviceDate: new Date(),
    performedBy: '',
    cost: '',
    parts: []
  });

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

          if (urlVehicleVin) {
            const matchedVeh = mergedVehicles.find((v) => v.vin === urlVehicleVin);
            setFormData((prev) => ({
              ...prev,
              vehicle_vin: urlVehicleVin,
              mileage: matchedVeh?.mileage !== undefined && matchedVeh?.mileage !== null ? matchedVeh.mileage : prev.mileage,
              performedBy: prev.performedBy || (isMasterUser ? user?.name || user?.email || '' : '')
            }));
          } else {
            setFormData((prev) => ({
              ...prev,
              performedBy: prev.performedBy || (isMasterUser ? user?.name || user?.email || '' : '')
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
            licensePlate: record.Vehicle.licensePlate || record.Vehicle.license_plate || ''
          };
          mergedVehicles = mergeVehiclesUnique([fallbackVehicle], mergedVehicles);
          targetVehicle = mergedVehicles[0] || null;
        }

        if (!alive) return;
        setVehicles(mergedVehicles);
        setVehiclesLoaded(true);
        setFormData({
          vehicle_vin: targetVehicle?.vin || record.vehicleVin || '',
          serviceType: record.serviceName || record.serviceType || '',
          description: record.description || '',
          mileage: record.mileage !== undefined && record.mileage !== null ? record.mileage : (targetVehicle?.mileage ?? ''),
          serviceDate: record.serviceDate ? new Date(record.serviceDate) : new Date(),
          performedBy: record.performedBy || record.performed_by || (isMasterUser ? user?.name || user?.email || '' : ''),
          cost: record.cost ?? '',
          parts: record.parts || []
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
  }, [id, isMasterUser, isNewRecord, location.search, t]);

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
      mileage: selectedVeh?.mileage !== undefined && selectedVeh?.mileage !== null ? selectedVeh.mileage : prev.mileage
    }));
  };


  const handleDateChange = (date) => {
    setFormData((prev) => ({
      ...prev,
      serviceDate: date
    }));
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

      const dateObj =
        formData.serviceDate instanceof Date && !Number.isNaN(formData.serviceDate.getTime())
          ? formData.serviceDate
          : new Date();

      const servicePayload = {
        vehicle_id: vehicle.id,
        user_id: vehicle.userId || undefined,
        service_type: formData.serviceType,
        description: formData.description,
        mileage: parseInt(formData.mileage, 10) || 0,
        service_date: dateObj.toISOString(),
        performed_by: formData.performedBy,
        cost: parseFloat(formData.cost) || 0
      };

      if (isNewRecord) {
        await serviceRecordsDao.create(servicePayload);
      } else {
        await serviceRecordsDao.update(id, servicePayload);
      }

      navigate('/service-records');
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
    <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
      <Paper elevation={3} sx={{ p: 3 }}>
        <Typography variant="h4" gutterBottom>
          {isNewRecord ? t('serviceRecord.add') : t('common.edit')}
        </Typography>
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
                      {vehicle.make || vehicle.brand} {vehicle.model}
                      {vehicle.licensePlate ? ` (${vehicle.licensePlate})` : ''}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            
            <Grid item xs={12} sm={6}>
              <FormControl fullWidth required>
                <InputLabel id="service-type-label">{t('serviceRecord.serviceType', 'Тип обслуговування')}</InputLabel>
                <Select
                  labelId="service-type-label"
                  name="serviceType"
                  value={formData.serviceType}
                  label={t('serviceRecord.serviceType', 'Тип обслуговування')}
                  onChange={handleChange}
                >
                  <MenuItem value="Технічне обслуговування (ТО)">{t('serviceTypes.maintenance', 'Технічне обслуговування (ТО)')}</MenuItem>
                  <MenuItem value="Ремонт">{t('serviceTypes.repair', 'Ремонт')}</MenuItem>
                  <MenuItem value="Діагностика">{t('serviceTypes.diagnostics', 'Діагностика')}</MenuItem>
                  <MenuItem value="Заміна мастила та фільтрів">{t('serviceTypes.oil_change', 'Заміна мастила та фільтрів')}</MenuItem>
                  <MenuItem value="Гальмівна система">{t('serviceTypes.brakes', 'Гальмівна система')}</MenuItem>
                  <MenuItem value="Ходова частина">{t('serviceTypes.suspension', 'Ходова частина')}</MenuItem>
                  <MenuItem value="Інше">{t('serviceTypes.other', 'Інше')}</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            
            <Grid item xs={12} sm={6}>
              <LocalizationProvider dateAdapter={AdapterDateFns}>
                <DatePicker
                  label={t('serviceRecord.serviceDate')}
                  value={formData.serviceDate}
                  onChange={handleDateChange}
                  slotProps={{ textField: { fullWidth: true, required: true } }}
                />
              </LocalizationProvider>
            </Grid>
            
            <Grid item xs={12} sm={6}>
              <TextField
                required
                fullWidth
                label={t('serviceRecord.mileage')}
                name="mileage"
                type="number"
                value={formData.mileage}
                onChange={handleChange}
                InputProps={{
                  endAdornment: <InputAdornment position="end">km</InputAdornment>,
                }}
              />
            </Grid>
            
            <Grid item xs={12} sm={6}>
              <TextField
                required
                fullWidth
                label={t('serviceRecord.cost')}
                name="cost"
                type="number"
                value={formData.cost}
                onChange={handleChange}
                InputProps={{
                  startAdornment: <InputAdornment position="start">$</InputAdornment>,
                }}
              />
            </Grid>
            
            <Grid item xs={12}>
              <TextField
                required
                fullWidth
                label={t('serviceRecord.performedBy')}
                name="performedBy"
                value={formData.performedBy}
                onChange={handleChange}
              />
            </Grid>
            
            <Grid item xs={12}>
              <TextField
                required
                fullWidth
                multiline
                rows={4}
                label={t('serviceRecord.description')}
                name="description"
                value={formData.description}
                onChange={handleChange}
              />
            </Grid>
            
            <Grid item xs={12} sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Button
                component={Link}
                to="/service-records"
                variant="outlined"
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="contained"
                color="primary"
                disabled={saving}
              >
                {saving ? <CircularProgress size={24} /> : t('common.save')}
              </Button>
            </Grid>
          </Grid>
        </Box>
      </Paper>
    </Container>
  );
};

export default ServiceRecordDetails;
