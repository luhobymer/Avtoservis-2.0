import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as servicesDao from '../../api/dao/servicesDao';
import * as serviceCategoriesDao from '../../api/dao/serviceCategoriesDao';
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
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';

const emptyForm = {
  name: '',
  description: '',
  price: '',
  duration: '',
  category_id: '',
  is_active: true,
};

const parseNumericOrText = (value) => {
  const raw = value == null ? '' : String(value).trim();
  if (!raw) return { number: null, text: null };
  const isPureNumber = /^-?\d+(?:[.,]\d+)?$/.test(raw);
  if (isPureNumber) {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) return { number: n, text: null };
  }
  return { number: null, text: raw };
};

const ServicesManagement = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(emptyForm);

  const title = useMemo(() => t('master.servicesTitle', 'Послуги'), [t]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, categoryList] = await Promise.all([
        servicesDao.list(),
        serviceCategoriesDao.listServiceCategories().catch(() => []),
      ]);
      setItems(list);
      setCategories(categoryList || []);
    } catch (e) {
      setItems([]);
      setError(e?.message || 'Failed to load services');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const grouped = useMemo(() => {
    const groups = categories.map((category) => ({
      category,
      services: [],
    }));
    const byId = new Map(groups.map((g) => [String(g.category.id), g]));
    const uncategorized = [];

    items.forEach((service) => {
      const key = service.category_id != null ? String(service.category_id) : null;
      const group = key ? byId.get(key) : null;
      if (group) {
        group.services.push(service);
      } else {
        uncategorized.push(service);
      }
    });

    if (uncategorized.length > 0 || groups.length === 0) {
      groups.push({ category: null, services: uncategorized });
    }

    return groups;
  }, [items, categories]);

  const openCreate = (categoryId = '') => {
    setSelected(null);
    setForm({ ...emptyForm, category_id: categoryId || '' });
    setOpen(true);
  };

  const openEdit = (row) => {
    setSelected(row);
    setForm({
      name: row.name || '',
      description: row.description || '',
      price: row.price_text ?? (row.price ?? ''),
      duration: row.duration_text ?? (row.duration ?? ''),
      category_id: row.category_id != null ? String(row.category_id) : '',
      is_active: row.is_active !== false,
    });
    setOpen(true);
  };

  const close = () => setOpen(false);

  const onChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const onToggleActive = (e) => {
    setForm((prev) => ({ ...prev, is_active: e.target.checked }));
  };

  const submit = async () => {
    try {
      setError(null);
      const priceParsed = parseNumericOrText(form.price);
      const durationParsed = parseNumericOrText(form.duration);
      const payload = {
        name: String(form.name || '').trim(),
        description: form.description || null,
        price: priceParsed.number,
        price_text: priceParsed.text,
        duration: durationParsed.number,
        duration_text: durationParsed.text,
        category_id: form.category_id || null,
        is_active: Boolean(form.is_active),
      };
      if (!payload.name) {
        setError(t('errors.validation', 'Перевірте введені дані'));
        return;
      }

      if (selected) {
        await servicesDao.update(selected.id, payload);
      } else {
        await servicesDao.create(payload);
      }
      await load();
      close();
    } catch (e) {
      setError(e?.message || 'Failed to save service');
    }
  };

  const remove = async (row) => {
    const ok = window.confirm(t('master.confirmDeleteService', 'Видалити послугу?'));
    if (!ok) return;
    try {
      setError(null);
      await servicesDao.remove(row.id);
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to delete service');
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Paper elevation={3} sx={{ p: 3, mt: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h5">{title}</Typography>
        <Button variant="contained" onClick={() => openCreate()}>
          {t('master.addService', 'Додати послугу')}
        </Button>
      </Box>
      <Divider sx={{ my: 2 }} />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {items.length === 0 && categories.length === 0 ? (
        <Alert severity="info">{t('master.noServices', 'Немає послуг')}</Alert>
      ) : (
        grouped.map((group) => (
          <Accordion key={group.category ? group.category.id : '__none__'} disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: 'flex', alignItems: 'center', flexGrow: 1 }}>
                <Typography sx={{ flexGrow: 1 }}>
                  {group.category ? group.category.name : t('services.noCategory', 'Без категорії')}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mr: 2 }}>
                  {t('admin.servicesCount', { count: group.services.length })}
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1 }}>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => openCreate(group.category ? String(group.category.id) : '')}
                >
                  {t('master.addService', 'Додати послугу')}
                </Button>
              </Box>
              {group.services.length === 0 ? (
                <Alert severity="info">{t('master.noServices', 'Немає послуг')}</Alert>
              ) : (
                <TableContainer component={Paper} variant="outlined">
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>{t('service.name', 'Назва')}</TableCell>
                        <TableCell>{t('service.price', 'Ціна')}</TableCell>
                        <TableCell>{t('service.duration', 'Тривалість')}</TableCell>
                        <TableCell>{t('service.active', 'Активна')}</TableCell>
                        <TableCell align="right">{t('common.actions')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {group.services.map((row) => (
                        <TableRow key={row.id} hover>
                          <TableCell>{row.name}</TableCell>
                          <TableCell>{row.price_text || row.price || ''}</TableCell>
                          <TableCell>{row.duration_text || row.duration || ''}</TableCell>
                          <TableCell>{row.is_active ? '✓' : ''}</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                            <Tooltip title={t('common.edit')}>
                              <IconButton size="small" onClick={() => openEdit(row)}>
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title={t('common.delete')}>
                              <IconButton size="small" color="error" onClick={() => remove(row)}>
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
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

      <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
        <DialogTitle>
          {selected ? t('master.editService', 'Редагувати послугу') : t('master.newService', 'Нова послуга')}
        </DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label={t('service.name', 'Назва')}
            name="name"
            value={form.name}
            onChange={onChange}
            margin="normal"
          />
          <TextField
            fullWidth
            label={t('service.description', 'Опис')}
            name="description"
            value={form.description}
            onChange={onChange}
            margin="normal"
            multiline
            rows={3}
          />
          <FormControl fullWidth margin="normal">
            <InputLabel>{t('services.category', 'Категорія')}</InputLabel>
            <Select
              name="category_id"
              value={form.category_id}
              label={t('services.category', 'Категорія')}
              onChange={onChange}
            >
              <MenuItem value="">{t('services.noCategory', 'Без категорії')}</MenuItem>
              {categories.map((category) => (
                <MenuItem key={category.id} value={String(category.id)}>
                  {category.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Box sx={{ display: 'flex', gap: 2 }}>
            <TextField
              fullWidth
              label={t('service.price', 'Ціна')}
              name="price"
              value={form.price}
              onChange={onChange}
              margin="normal"
              inputMode="decimal"
            />
            <TextField
              fullWidth
              label={t('service.duration', 'Тривалість (хв)')}
              name="duration"
              value={form.duration}
              onChange={onChange}
              margin="normal"
              inputMode="numeric"
            />
          </Box>
          <FormControlLabel
            control={<Checkbox checked={Boolean(form.is_active)} onChange={onToggleActive} />}
            label={t('service.active', 'Активна')}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={submit}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
};

export default ServicesManagement;
