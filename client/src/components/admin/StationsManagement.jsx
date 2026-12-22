import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as stationsDao from '../../api/dao/stationsDao';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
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

const emptyForm = {
  name: '',
  address: '',
  phone: '',
  working_hours: '',
  description: '',
};

const StationsManagement = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(emptyForm);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await stationsDao.listAll();
      setItems(list);
    } catch (e) {
      setItems([]);
      setError(e?.message || 'Failed to load stations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setSelected(null);
    setForm(emptyForm);
    setOpen(true);
  };

  const openEdit = (row) => {
    setSelected(row);
    setForm({
      name: row.name || '',
      address: row.address || '',
      phone: row.phone || '',
      working_hours: row.working_hours || '',
      description: row.description || '',
    });
    setOpen(true);
  };

  const close = () => setOpen(false);

  const onChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const submit = async () => {
    try {
      setError(null);
      const payload = {
        name: String(form.name || '').trim(),
        address: form.address || null,
        phone: form.phone || null,
        working_hours: form.working_hours || null,
        description: form.description || null,
      };
      if (!payload.name) {
        setError(t('errors.validation', 'Перевірте введені дані'));
        return;
      }

      if (selected) {
        await stationsDao.update(selected.id, payload);
      } else {
        await stationsDao.create(payload);
      }
      await load();
      close();
    } catch (e) {
      setError(e?.message || 'Failed to save station');
    }
  };

  const remove = async (row) => {
    const ok = window.confirm(t('admin.confirmDeleteStation', 'Видалити СТО?'));
    if (!ok) return;
    try {
      setError(null);
      await stationsDao.remove(row.id);
      await load();
    } catch (e) {
      setError(e?.message || 'Failed to delete station');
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
        <Typography variant="h5">{t('admin.stations', 'СТО')}</Typography>
        <Button variant="contained" onClick={openCreate}>
          {t('admin.addStation', 'Додати СТО')}
        </Button>
      </Box>
      <Divider sx={{ my: 2 }} />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {items.length === 0 ? (
        <Alert severity="info">{t('admin.noStations', 'Немає СТО')}</Alert>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>{t('admin.stationName', 'Назва')}</TableCell>
                <TableCell>{t('admin.stationAddress', 'Адреса')}</TableCell>
                <TableCell>{t('admin.stationPhone', 'Телефон')}</TableCell>
                <TableCell>{t('admin.stationWorkingHours', 'Графік роботи')}</TableCell>
                <TableCell align="right">{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((row) => (
                <TableRow key={row.id} hover>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>{row.address || ''}</TableCell>
                  <TableCell>{row.phone || ''}</TableCell>
                  <TableCell>{row.working_hours || ''}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => openEdit(row)} sx={{ mr: 1 }}>
                      {t('common.edit')}
                    </Button>
                    <Button size="small" color="error" onClick={() => remove(row)}>
                      {t('common.delete')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
        <DialogTitle>
          {selected ? t('admin.editStation', 'Редагувати СТО') : t('admin.newStation', 'Нова СТО')}
        </DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            required
            label={t('admin.stationName', 'Назва')}
            name="name"
            value={form.name}
            onChange={onChange}
            margin="normal"
          />
          <TextField
            fullWidth
            label={t('admin.stationAddress', 'Адреса')}
            name="address"
            value={form.address}
            onChange={onChange}
            margin="normal"
          />
          <TextField
            fullWidth
            label={t('admin.stationPhone', 'Телефон')}
            name="phone"
            value={form.phone}
            onChange={onChange}
            margin="normal"
          />
          <TextField
            fullWidth
            label={t('admin.stationWorkingHours', 'Графік роботи')}
            name="working_hours"
            value={form.working_hours}
            onChange={onChange}
            margin="normal"
            placeholder={t('admin.stationWorkingHoursHint', 'Напр.: Пн-Пт 9:00-18:00')}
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

export default StationsManagement;
