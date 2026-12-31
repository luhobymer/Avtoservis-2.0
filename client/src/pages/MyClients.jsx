import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  Container,
  Typography,
  Paper,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  Avatar,
  Button,
  Box,
  CircularProgress,
  Alert,
  Divider,
  Tabs,
  Tab,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Checkbox,
  Chip,
  FormControlLabel
} from '@mui/material';
import {
  Person as PersonIcon,
  CheckCircle as CheckCircleIcon
} from '@mui/icons-material';
import { resolveUrl } from '../config/api';

const api = {
  getMyClients: async () => {
    const token = localStorage.getItem('auth_token');
    const res = await fetch(resolveUrl('/api/relationships/clients'), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      throw new Error('Failed to load clients');
    }
    return res.json();
  },
  updateStatus: async (id, status) => {
    const token = localStorage.getItem('auth_token');
    const res = await fetch(resolveUrl(`/api/relationships/${id}`), {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}` 
      },
      body: JSON.stringify({ status })
    });
    if (!res.ok) throw new Error('Failed to update status');
    return res.json();
  },
  createClientWithRelationship: async ({ firstName, lastName, phone }) => {
    const token = localStorage.getItem('auth_token');
    const cleanedPhone = String(phone || '').trim().replace(/[^\d+]/g, '');
    let normalizedPhone = cleanedPhone;
    if (normalizedPhone.startsWith('0')) {
      normalizedPhone = `+380${normalizedPhone.slice(1)}`;
    } else if (normalizedPhone.startsWith('380')) {
      normalizedPhone = `+${normalizedPhone}`;
    }

    // Generate a random temporary password instead of a hardcoded one
    const temporaryPassword = Math.random().toString(36).slice(2, 10) + Math.floor(Math.random() * 100);

    const registerRes = await fetch(resolveUrl('/api/auth/register'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({
        name: `${firstName} ${lastName}`.trim(),
        firstName,
        lastName,
        phone: normalizedPhone,
        password: temporaryPassword,
        role: 'client'
      })
    });
    if (!registerRes.ok) {
      let message = 'Failed to create client';
      try {
        const body = await registerRes.json();
        if (body && typeof body.message === 'string') {
          message = body.message;
        }
      } catch (error) {
        void error;
      }
      throw new Error(message);
    }
    const registerData = await registerRes.json();
    const createdUser = registerData?.user || registerData;
    if (!createdUser?.id) {
      throw new Error('Invalid user response');
    }

    const relRes = await fetch(resolveUrl('/api/relationships/clients'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ client_id: createdUser.id })
    });
    if (!relRes.ok) {
      let message = 'Failed to create relationship';
      try {
        const body = await relRes.json();
        if (body && typeof body.message === 'string') {
          message = body.message;
        }
      } catch (error) {
        void error;
      }
      throw new Error(message);
    }

    return {
      id: createdUser.id,
      client_id: createdUser.id,
      name: createdUser.name || `${firstName} ${lastName}`.trim(),
      email: createdUser.email || '',
      phone: createdUser.phone || normalizedPhone,
      status: 'accepted',
      temporaryPassword
    };
  },
  sendTelegramMessage: async (clientIds, message) => {
    const token = localStorage.getItem('auth_token');
    const res = await fetch(resolveUrl('/api/relationships/message'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ client_ids: clientIds, message })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.message || 'Failed to send message');
    }
    return data;
  }
};

const MyClients = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [tabValue, setTabValue] = useState(0); // 0: All, 1: Pending, 2: Accepted
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState('');
  const [addForm, setAddForm] = useState({
    firstName: '',
    lastName: '',
    phone: ''
  });

  const [msgDialogOpen, setMsgDialogOpen] = useState(false);
  const [msgText, setMsgText] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [selectAll, setSelectAll] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);

  const pickContactForClient = async () => {
    try {
      const contactsApi = navigator?.contacts;
      const canSelect = typeof contactsApi?.select === 'function';
      if (!canSelect) {
        setAddError(
          'Вибір контактів не підтримується цим браузером. Введіть дані вручну або відкрийте сайт у Chrome на Android.'
        );
        return;
      }

      const picked = await contactsApi.select(['name', 'tel'], { multiple: false });
      const contact = Array.isArray(picked) ? picked[0] : null;
      if (!contact) return;

      const nameRaw =
        (Array.isArray(contact.name) ? contact.name[0] : contact.name) || '';
      const phoneRaw =
        (Array.isArray(contact.tel) ? contact.tel[0] : contact.tel) || '';

      const parts = String(nameRaw).trim().split(/\s+/).filter(Boolean);
      const firstName = parts[0] || '';
      const lastName = parts.slice(1).join(' ');
      const phone = String(phoneRaw).trim();

      setAddForm((prev) => ({
        ...prev,
        firstName,
        lastName,
        phone
      }));
    } catch (err) {
      void err;
      setAddError(t('common.error', 'Помилка'));
    }
  };

  useEffect(() => {
    fetchClients();
  }, []);

  const fetchClients = async () => {
    try {
      setLoading(true);
      const data = await api.getMyClients();
      setClients(data);
    } catch (err) {
      console.error(err);
      setError('Failed to load clients');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusUpdate = async (id, status) => {
    try {
      await api.updateStatus(id, status);
      fetchClients();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAddClientChange = (e) => {
    const { name, value } = e.target;
    setAddForm((prev) => ({
      ...prev,
      [name]: value
    }));
  };

  const handleCreateClient = async () => {
    const firstName = String(addForm.firstName || '').trim();
    const lastName = String(addForm.lastName || '').trim();
    const phone = String(addForm.phone || '').trim();
    if (!firstName || !lastName || !phone) {
      setAddError(t('validation.please_fill_all_fields', 'Заповніть усі поля'));
      return;
    }
    const cleanedPhone = phone.replace(/[^\d+]/g, '');
    const phoneRegex = /^(\+?380|0)\d{9}$/;
    if (!phoneRegex.test(cleanedPhone)) {
      setAddError(t('validation.invalid_phone', 'Невірний формат телефону'));
      return;
    }

    setAddSaving(true);
    setAddError('');
    try {
      const created = await api.createClientWithRelationship({ firstName, lastName, phone: cleanedPhone });
      await fetchClients();
      setAddDialogOpen(false);
      setAddForm({ firstName: '', lastName: '', phone: '' });
      if (created?.temporaryPassword) {
        toast.success(
          t('clients.createdWithTempPassword', 'Клієнта створено. Тимчасовий пароль для входу: {{password}}', { password: created.temporaryPassword }),
          { autoClose: 15000 }
        );
      } else {
        toast.success(t('clients.created', 'Клієнта створено'));
      }
    } catch (err) {
      setAddError(err?.message || t('common.error', 'Помилка'));
    } finally {
      setAddSaving(false);
    }
  };

  const acceptedClients = clients.filter((c) => c.status === 'accepted');

  const openMessageDialog = () => {
    setSelectedIds([]);
    setSelectAll(false);
    setMsgText('');
    setMsgDialogOpen(true);
  };

  const toggleClient = (id) => {
    setSelectAll(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (checked) => {
    setSelectAll(checked);
    setSelectedIds(checked ? acceptedClients.map((c) => c.client_id || c.id) : []);
  };

  const showSendResult = (result) => {
    if (result.telegram_configured === false) {
      toast.warning(
        t('clients.tgNotConfigured', 'Telegram не налаштовано на сервері (TELEGRAM_BOT_TOKEN). Повідомлення збережено у сповіщеннях.')
      );
      return;
    }
    const notLinked = result.reasons?.not_linked || 0;
    if (result.sent === 0 && notLinked > 0) {
      toast.warning(
        t('clients.noneLinked', 'Жоден клієнт не привʼязав Telegram-бота. Повідомлення збережено у сповіщеннях.')
      );
      return;
    }
    toast.success(
      t('clients.messageSent', 'Надіслано: {{sent}} з {{total}} (без Telegram: {{skipped}})', {
        sent: result.sent,
        total: result.total,
        skipped: result.skipped
      })
    );
  };

  const handleSendMessage = async () => {
    const message = String(msgText || '').trim();
    if (!message) {
      toast.error(t('validation.please_fill_all_fields', 'Заповніть усі поля'));
      return;
    }
    if (!selectAll && selectedIds.length === 0) {
      toast.error(t('clients.selectClient', 'Оберіть клієнтів'));
      return;
    }
    setSendingMsg(true);
    try {
      const result = await api.sendTelegramMessage(selectAll ? 'all' : selectedIds, message);
      showSendResult(result);
      setMsgDialogOpen(false);
    } catch (err) {
      toast.error(err?.message || t('common.error', 'Помилка'));
    } finally {
      setSendingMsg(false);
    }
  };

  const filteredClients = clients.filter(client => {
    if (tabValue === 1) return client.status === 'pending';
    if (tabValue === 2) return client.status === 'accepted';
    return true;
  });

  return (
    <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
      <Paper sx={{ p: 3 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h5" gutterBottom>{t('clients.title', 'Мої Клієнти')}</Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button
              variant="outlined"
              onClick={openMessageDialog}
              disabled={acceptedClients.length === 0}
            >
              {t('clients.sendTelegram', '📨 Повідомлення в Telegram')}
            </Button>
            <Button
              variant="contained"
              onClick={() => {
                setAddForm({ firstName: '', lastName: '', phone: '' });
                setAddError('');
                setAddDialogOpen(true);
              }}
            >
              {t('clients.add', 'Додати клієнта')}
            </Button>
          </Box>
        </Box>
        
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <>
            <Tabs value={tabValue} onChange={(e, val) => setTabValue(val)} sx={{ mb: 2 }}>
              <Tab label={t('common.all', 'Всі')} />
              <Tab label={t('status.pending', 'Запити')} />
              <Tab label={t('status.active', 'Активні')} />
            </Tabs>

            <List>
              {filteredClients.length === 0 ? (
                <Typography align="center" color="text.secondary" sx={{ py: 4 }}>
                  {t('clients.empty', 'Список порожній')}
                </Typography>
              ) : (
                filteredClients.map((client) => (
                  <React.Fragment key={client.id}>
                    <ListItem
                      alignItems="flex-start"
                      button
                      onClick={() => navigate(`/my-clients/${encodeURIComponent(client.client_id || client.id)}`)}
                    >
                      <ListItemAvatar>
                        <Avatar src={client.avatar_url}><PersonIcon /></Avatar>
                      </ListItemAvatar>
                      <ListItemText
                        primary={client.name || client.email}
                        secondary={
                          <>
                            <Typography component="span" variant="body2" color="text.primary">
                              {client.city}
                            </Typography>
                            {client.phone && ` — ${client.phone}`}
                            <br />
                            <Typography component="span" variant="caption" color="text.secondary">
                              Status: {client.status}
                            </Typography>
                          </>
                        }
                      />
                      
                      {client.status === 'pending' && (
                        <Box sx={{ display: 'flex', gap: 1 }}>
                          <Button 
                            variant="outlined" 
                            color="error" 
                            size="small"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStatusUpdate(client.id, 'rejected');
                            }}
                          >
                            {t('common.reject', 'Відхилити')}
                          </Button>
                          <Button 
                            variant="contained" 
                            color="success" 
                            size="small"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStatusUpdate(client.id, 'accepted');
                            }}
                          >
                            {t('common.accept', 'Прийняти')}
                          </Button>
                        </Box>
                      )}
                      {client.status === 'accepted' && (
                        <CheckCircleIcon color="success" />
                      )}
                    </ListItem>
                    <Divider variant="inset" component="li" />
                  </React.Fragment>
                ))
              )}
            </List>
          </>
        )}
      </Paper>

      <Dialog open={addDialogOpen} onClose={() => !addSaving && setAddDialogOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{t('clients.add', 'Додати клієнта')}</DialogTitle>
        <DialogContent>
          {addError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {addError}
            </Alert>
          )}
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
            <Button onClick={pickContactForClient} disabled={addSaving}>
              {t('contacts.from_phone', 'З контактів')}
            </Button>
          </Box>
          <TextField
            margin="dense"
            label={t('common.name_placeholder', 'Введіть імʼя')}
            fullWidth
            name="firstName"
            value={addForm.firstName}
            onChange={handleAddClientChange}
          />
          <TextField
            margin="dense"
            label={t('common.lastname_placeholder', 'Введіть прізвище')}
            fullWidth
            name="lastName"
            value={addForm.lastName}
            onChange={handleAddClientChange}
          />
          <TextField
            margin="dense"
            label={t('common.phone_placeholder', 'Наприклад: 0501234567')}
            fullWidth
            name="phone"
            value={addForm.phone}
            onChange={handleAddClientChange}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddDialogOpen(false)} disabled={addSaving}>
            {t('common.cancel', 'Скасувати')}
          </Button>
          <Button onClick={handleCreateClient} disabled={addSaving} variant="contained">
            {addSaving ? <CircularProgress size={20} /> : t('common.save', 'Зберегти')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={msgDialogOpen} onClose={() => !sendingMsg && setMsgDialogOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{t('clients.sendTelegram', '📨 Повідомлення в Telegram')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {t('clients.telegramHint', 'Отримають лише клієнти з привʼязаним ботом. Також повідомлення збережеться у їхніх сповіщеннях.')}
          </Typography>

          <FormControlLabel
            control={
              <Checkbox
                checked={selectAll}
                onChange={(e) => handleSelectAll(e.target.checked)}
              />
            }
            label={t('clients.allClients', 'Усі активні клієнти')}
          />

          <Box sx={{ maxHeight: 220, overflow: 'auto', mb: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
            {acceptedClients.length === 0 ? (
              <Typography sx={{ p: 2 }} color="text.secondary">
                {t('clients.empty', 'Список порожній')}
              </Typography>
            ) : (
              acceptedClients.map((client) => {
                const id = client.client_id || client.id;
                return (
                  <Box
                    key={id}
                    sx={{ display: 'flex', alignItems: 'center', px: 1 }}
                  >
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={selectAll || selectedIds.includes(id)}
                          disabled={selectAll}
                          onChange={() => toggleClient(id)}
                        />
                      }
                      label={
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Typography variant="body2">{client.name || client.email}</Typography>
                          {client.telegram_linked && (
                            <Chip size="small" label="Telegram" color="primary" variant="outlined" />
                          )}
                        </Box>
                      }
                    />
                  </Box>
                );
              })
            )}
          </Box>

          <TextField
            label={t('clients.messageText', 'Текст повідомлення')}
            fullWidth
            multiline
            minRows={3}
            maxRows={8}
            value={msgText}
            onChange={(e) => setMsgText(e.target.value)}
            inputProps={{ maxLength: 4000 }}
            helperText={`${msgText.length}/4000`}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMsgDialogOpen(false)} disabled={sendingMsg}>
            {t('common.cancel', 'Скасувати')}
          </Button>
          <Button
            onClick={handleSendMessage}
            disabled={sendingMsg || (!selectAll && selectedIds.length === 0) || !msgText.trim()}
            variant="contained"
          >
            {sendingMsg ? <CircularProgress size={20} /> : t('clients.send', 'Надіслати')}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
};

export default MyClients;
