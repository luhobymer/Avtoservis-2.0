import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as carBrandsDao from '../../api/dao/carBrandsDao';
import * as manufacturersDao from '../../api/dao/partManufacturersDao';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

const emptyLocalizedForm = {
  name: '',
  name_uk: '',
  name_ru: '',
  name_en: '',
  start_year: '',
  end_year: '',
  is_active: true,
};

const emptyManufacturerForm = {
  name: '',
  country: '',
  is_active: true,
};

const DirectoriesManagement = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [brands, setBrands] = useState([]);
  const [manufacturers, setManufacturers] = useState([]);

  const [brandDialog, setBrandDialog] = useState({ open: false, selected: null, form: emptyLocalizedForm });
  const [modelDialog, setModelDialog] = useState({ open: false, selected: null, brandId: null, form: emptyLocalizedForm });
  const [manufacturerDialog, setManufacturerDialog] = useState({ open: false, selected: null, form: emptyManufacturerForm });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [brandList, manufacturerList] = await Promise.all([
        carBrandsDao.listBrands(),
        manufacturersDao.listAll(),
      ]);
      setBrands(brandList);
      setManufacturers(manufacturerList);
    } catch (e) {
      setError(e?.message || 'Failed to load directories');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const onFormChange = (setter) => (e) => {
    const { name, value } = e.target;
    setter((prev) => ({ ...prev, [name]: value }));
  };

  const onActiveChange = (setter) => (e) => {
    setter((prev) => ({ ...prev, is_active: e.target.checked }));
  };

  // --- Brands ---
  const openBrandCreate = () => {
    setBrandDialog({ open: true, selected: null, form: emptyLocalizedForm });
  };

  const openBrandEdit = (brand) => {
    setBrandDialog({
      open: true,
      selected: brand,
      form: {
        name: brand.name || '',
        name_uk: brand.name_uk || '',
        name_ru: brand.name_ru || '',
        name_en: brand.name_en || '',
        is_active: brand.is_active !== 0 && brand.is_active !== false,
      },
    });
  };

  const submitBrand = async () => {
    try {
      setError(null);
      const payload = { ...brandDialog.form, name: brandDialog.form.name.trim() };
      if (!payload.name) {
        setError(t('errors.validation', 'Перевірте введені дані'));
        return;
      }
      if (brandDialog.selected) {
        await carBrandsDao.updateBrand(brandDialog.selected.id, payload);
      } else {
        await carBrandsDao.createBrand(payload);
      }
      setBrandDialog({ open: false, selected: null, form: emptyLocalizedForm });
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to save brand');
    }
  };

  const removeBrand = async (brand) => {
    const ok = window.confirm(t('admin.confirmDeleteBrand', 'Видалити марку та всі її моделі?'));
    if (!ok) return;
    try {
      setError(null);
      await carBrandsDao.deleteBrand(brand.id);
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to delete brand');
    }
  };

  // --- Models ---
  const openModelCreate = (brandId) => {
    setModelDialog({ open: true, selected: null, brandId, form: emptyLocalizedForm });
  };

  const openModelEdit = (brandId, model) => {
    setModelDialog({
      open: true,
      selected: model,
      brandId,
      form: {
        name: model.name || '',
        name_uk: model.name_uk || '',
        name_ru: model.name_ru || '',
        name_en: model.name_en || '',
        start_year: model.start_year ?? '',
        end_year: model.end_year ?? '',
        is_active: model.is_active !== 0 && model.is_active !== false,
      },
    });
  };

  const submitModel = async () => {
    try {
      setError(null);
      const payload = { ...modelDialog.form, name: modelDialog.form.name.trim() };
      if (!payload.name) {
        setError(t('errors.validation', 'Перевірте введені дані'));
        return;
      }
      if (modelDialog.selected) {
        await carBrandsDao.updateModel(modelDialog.selected.id, payload);
      } else {
        await carBrandsDao.createModel({ ...payload, brand_id: modelDialog.brandId });
      }
      setModelDialog({ open: false, selected: null, brandId: null, form: emptyLocalizedForm });
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to save model');
    }
  };

  const removeModel = async (model) => {
    const ok = window.confirm(t('admin.confirmDeleteModel', 'Видалити модель?'));
    if (!ok) return;
    try {
      setError(null);
      await carBrandsDao.deleteModel(model.id);
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to delete model');
    }
  };

  // --- Manufacturers ---
  const openManufacturerCreate = () => {
    setManufacturerDialog({ open: true, selected: null, form: emptyManufacturerForm });
  };

  const openManufacturerEdit = (item) => {
    setManufacturerDialog({
      open: true,
      selected: item,
      form: {
        name: item.name || '',
        country: item.country || '',
        is_active: item.is_active !== 0 && item.is_active !== false,
      },
    });
  };

  const submitManufacturer = async () => {
    try {
      setError(null);
      const payload = { ...manufacturerDialog.form, name: manufacturerDialog.form.name.trim() };
      if (!payload.name) {
        setError(t('errors.validation', 'Перевірте введені дані'));
        return;
      }
      if (manufacturerDialog.selected) {
        await manufacturersDao.update(manufacturerDialog.selected.id, payload);
      } else {
        await manufacturersDao.create(payload);
      }
      setManufacturerDialog({ open: false, selected: null, form: emptyManufacturerForm });
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to save manufacturer');
    }
  };

  const removeManufacturer = async (item) => {
    const ok = window.confirm(t('admin.confirmDeleteManufacturer', 'Видалити виробника?'));
    if (!ok) return;
    try {
      setError(null);
      await manufacturersDao.remove(item.id);
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to delete manufacturer');
    }
  };

  const localizedFields = (form, onChange, onActive) => (
    <>
      <TextField
        fullWidth required margin="normal"
        label={t('admin.dirName', 'Назва')}
        name="name" value={form.name} onChange={onChange}
      />
      <Box sx={{ display: 'flex', gap: 2 }}>
        <TextField fullWidth margin="normal" label={t('admin.dirNameUk', 'Назва (укр)')} name="name_uk" value={form.name_uk} onChange={onChange} />
        <TextField fullWidth margin="normal" label={t('admin.dirNameRu', 'Назва (рос)')} name="name_ru" value={form.name_ru} onChange={onChange} />
        <TextField fullWidth margin="normal" label={t('admin.dirNameEn', 'Назва (англ)')} name="name_en" value={form.name_en} onChange={onChange} />
      </Box>
      <FormControlLabel
        control={<Checkbox checked={Boolean(form.is_active)} onChange={onActive} />}
        label={t('service.active', 'Активна')}
      />
    </>
  );

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Paper elevation={3} sx={{ p: 3, mt: 3 }}>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* Car brands & models */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h5">{t('admin.carCatalog', 'Марки та моделі авто')}</Typography>
        <Button variant="contained" onClick={openBrandCreate}>
          {t('admin.addBrand', 'Додати марку')}
        </Button>
      </Box>
      <Divider sx={{ my: 2 }} />

      {brands.length === 0 ? (
        <Alert severity="info">{t('admin.noBrands', 'Немає марок')}</Alert>
      ) : (
        brands.map((brand) => (
          <Accordion key={brand.id} disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: 'flex', alignItems: 'center', flexGrow: 1 }}>
                <Typography sx={{ flexGrow: 1 }}>
                  {brand.name}
                  {brand.name_uk ? ` (${brand.name_uk})` : ''}
                  {!brand.is_active && brand.is_active !== undefined ? ` — ${t('service.inactive', 'неактивна')}` : ''}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mr: 2 }}>
                  {t('admin.modelsCount', { count: (brand.models || []).length })}
                </Typography>
                <Button size="small" onClick={(e) => { e.stopPropagation(); openBrandEdit(brand); }} sx={{ mr: 1 }}>
                  {t('common.edit')}
                </Button>
                <Button size="small" color="error" onClick={(e) => { e.stopPropagation(); removeBrand(brand); }}>
                  {t('common.delete')}
                </Button>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1 }}>
                <Button size="small" variant="outlined" onClick={() => openModelCreate(brand.id)}>
                  {t('admin.addModel', 'Додати модель')}
                </Button>
              </Box>
              {(brand.models || []).length === 0 ? (
                <Alert severity="info">{t('admin.noModels', 'Немає моделей')}</Alert>
              ) : (
                <TableContainer component={Paper} variant="outlined">
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>{t('admin.dirName', 'Назва')}</TableCell>
                        <TableCell>{t('admin.dirNameUk', 'Назва (укр)')}</TableCell>
                        <TableCell>{t('admin.dirNameRu', 'Назва (рос)')}</TableCell>
                        <TableCell>{t('admin.dirNameEn', 'Назва (англ)')}</TableCell>
                        <TableCell>{t('admin.modelYears', 'Роки випуску')}</TableCell>
                        <TableCell>{t('service.active', 'Активна')}</TableCell>
                        <TableCell align="right">{t('common.actions')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {brand.models.map((model) => (
                        <TableRow key={model.id} hover>
                          <TableCell>{model.name}</TableCell>
                          <TableCell>{model.name_uk || ''}</TableCell>
                          <TableCell>{model.name_ru || ''}</TableCell>
                          <TableCell>{model.name_en || ''}</TableCell>
                          <TableCell>
                            {model.start_year || model.end_year
                              ? `${model.start_year ?? '—'}–${model.end_year ?? '—'}`
                              : ''}
                          </TableCell>
                          <TableCell>{model.is_active ? '✓' : ''}</TableCell>
                          <TableCell align="right">
                            <Button size="small" onClick={() => openModelEdit(brand.id, model)} sx={{ mr: 1 }}>
                              {t('common.edit')}
                            </Button>
                            <Button size="small" color="error" onClick={() => removeModel(model)}>
                              {t('common.delete')}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </AccordionDetails>
          </Accordion>
        ))
      )}

      <Divider sx={{ my: 4 }} />

      {/* Part manufacturers */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h5">{t('admin.manufacturers', 'Виробники запчастин')}</Typography>
        <Button variant="contained" onClick={openManufacturerCreate}>
          {t('admin.addManufacturer', 'Додати виробника')}
        </Button>
      </Box>
      <Divider sx={{ my: 2 }} />

      {manufacturers.length === 0 ? (
        <Alert severity="info">{t('admin.noManufacturers', 'Немає виробників')}</Alert>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>{t('admin.dirName', 'Назва')}</TableCell>
                <TableCell>{t('admin.manufacturerCountry', 'Країна')}</TableCell>
                <TableCell>{t('service.active', 'Активна')}</TableCell>
                <TableCell align="right">{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {manufacturers.map((item) => (
                <TableRow key={item.id} hover>
                  <TableCell>{item.name}</TableCell>
                  <TableCell>{item.country || ''}</TableCell>
                  <TableCell>{item.is_active ? '✓' : ''}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => openManufacturerEdit(item)} sx={{ mr: 1 }}>
                      {t('common.edit')}
                    </Button>
                    <Button size="small" color="error" onClick={() => removeManufacturer(item)}>
                      {t('common.delete')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Brand dialog */}
      <Dialog open={brandDialog.open} onClose={() => setBrandDialog({ open: false, selected: null, form: emptyLocalizedForm })} fullWidth maxWidth="sm">
        <DialogTitle>
          {brandDialog.selected ? t('admin.editBrand', 'Редагувати марку') : t('admin.newBrand', 'Нова марка')}
        </DialogTitle>
        <DialogContent>
          {localizedFields(brandDialog.form, onFormChange((f) => setBrandDialog((p) => ({ ...p, form: f(p.form) }))), onActiveChange((f) => setBrandDialog((p) => ({ ...p, form: f(p.form) }))))}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBrandDialog({ open: false, selected: null, form: emptyLocalizedForm })}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={submitBrand}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      {/* Model dialog */}
      <Dialog open={modelDialog.open} onClose={() => setModelDialog({ open: false, selected: null, brandId: null, form: emptyLocalizedForm })} fullWidth maxWidth="sm">
        <DialogTitle>
          {modelDialog.selected ? t('admin.editModel', 'Редагувати модель') : t('admin.newModel', 'Нова модель')}
        </DialogTitle>
        <DialogContent>
          {localizedFields(modelDialog.form, onFormChange((f) => setModelDialog((p) => ({ ...p, form: f(p.form) }))), onActiveChange((f) => setModelDialog((p) => ({ ...p, form: f(p.form) }))))}
          <Box sx={{ display: 'flex', gap: 2 }}>
            <TextField
              fullWidth margin="normal" type="number"
              label={t('admin.modelStartYear', 'Рік початку випуску')}
              name="start_year" value={modelDialog.form.start_year}
              onChange={onFormChange((f) => setModelDialog((p) => ({ ...p, form: f(p.form) })))}
              inputProps={{ min: 1900, max: 2100 }}
            />
            <TextField
              fullWidth margin="normal" type="number"
              label={t('admin.modelEndYear', 'Рік завершення випуску')}
              name="end_year" value={modelDialog.form.end_year}
              onChange={onFormChange((f) => setModelDialog((p) => ({ ...p, form: f(p.form) })))}
              inputProps={{ min: 1900, max: 2100 }}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setModelDialog({ open: false, selected: null, brandId: null, form: emptyLocalizedForm })}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={submitModel}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      {/* Manufacturer dialog */}
      <Dialog open={manufacturerDialog.open} onClose={() => setManufacturerDialog({ open: false, selected: null, form: emptyManufacturerForm })} fullWidth maxWidth="sm">
        <DialogTitle>
          {manufacturerDialog.selected ? t('admin.editManufacturer', 'Редагувати виробника') : t('admin.newManufacturer', 'Новий виробник')}
        </DialogTitle>
        <DialogContent>
          <TextField
            fullWidth required margin="normal"
            label={t('admin.dirName', 'Назва')}
            name="name" value={manufacturerDialog.form.name}
            onChange={onFormChange((f) => setManufacturerDialog((p) => ({ ...p, form: f(p.form) })))}
          />
          <TextField
            fullWidth margin="normal"
            label={t('admin.manufacturerCountry', 'Країна')}
            name="country" value={manufacturerDialog.form.country}
            onChange={onFormChange((f) => setManufacturerDialog((p) => ({ ...p, form: f(p.form) })))}
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={Boolean(manufacturerDialog.form.is_active)}
                onChange={onActiveChange((f) => setManufacturerDialog((p) => ({ ...p, form: f(p.form) })))}
              />
            }
            label={t('service.active', 'Активна')}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setManufacturerDialog({ open: false, selected: null, form: emptyManufacturerForm })}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={submitManufacturer}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
};

export default DirectoriesManagement;
