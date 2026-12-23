import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/useAuth';
import { Navigate, useSearchParams } from 'react-router-dom';
import {
  Container,
  Typography,
  Paper,
  Box,
  Divider,
  Tabs,
  Tab
} from '@mui/material';

// Admin components
import DashboardStats from '../components/admin/DashboardStats';
import StationsManagement from '../components/admin/StationsManagement';
import ServicesManagement from '../components/admin/ServicesManagement';
import UsersManagement from '../components/admin/UsersManagement';
import VehiclesManagement from '../components/admin/VehiclesManagement';
import AppointmentsManagement from '../components/admin/AppointmentsManagement';
import ServiceRecordsManagement from '../components/admin/ServiceRecordsManagement';
import PartsManagement from '../components/admin/PartsManagement';
import InsuranceManagement from '../components/admin/InsuranceManagement';
import DirectoriesManagement from '../components/admin/DirectoriesManagement';

const AdminPanel = () => {
  const { t } = useTranslation();
  const { isAdmin, user } = useAuth();
  const isAppAdmin = String(user?.role || '').toLowerCase() === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const tabFromUrl = Number.parseInt(searchParams.get('tab') ?? '', 10);
  const [activeTab, setActiveTab] = useState(
    Number.isFinite(tabFromUrl) && tabFromUrl >= 0 && tabFromUrl <= 9 ? tabFromUrl : 0
  );

  useEffect(() => {
    if (Number.isFinite(tabFromUrl) && tabFromUrl >= 0 && tabFromUrl <= 9) {
      setActiveTab(tabFromUrl);
    }
  }, [tabFromUrl]);

  // Redirect if not master-mechanic (єдиний "адмін")
  if (!isAdmin()) {
    return <Navigate to="/" />;
  }

  const handleTabChange = (event, newValue) => {
    setActiveTab(newValue);
    setSearchParams({ tab: String(newValue) }, { replace: true });
  };

  return (
    <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }}>
      <Paper elevation={3} sx={{ p: 3 }}>
        <Typography variant="h4" gutterBottom>
          {t('admin.title')}
        </Typography>
        <Divider sx={{ mb: 3 }} />

        {!isAppAdmin && (
        <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
          <Tabs
            value={activeTab}
            onChange={handleTabChange}
            aria-label="admin tabs"
            variant="scrollable"
            scrollButtons="auto"
          >
            <Tab label={t('admin.dashboard')} id="tab-0" />
            <Tab label={t('admin.stations')} id="tab-1" />
            <Tab label={t('admin.services')} id="tab-2" />
            <Tab label={t('admin.directories')} id="tab-3" />
            <Tab label={t('admin.users')} id="tab-4" />
            <Tab label={t('admin.vehicles')} id="tab-5" />
            <Tab label={t('admin.appointments')} id="tab-6" />
            <Tab label={t('admin.serviceRecords')} id="tab-7" />
            <Tab label={t('admin.parts')} id="tab-8" />
            <Tab label={t('admin.insurance')} id="tab-9" />
          </Tabs>
        </Box>
        )}

        {/* Tab Panels */}
        <div role="tabpanel" hidden={activeTab !== 0}>
          {activeTab === 0 && <DashboardStats />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 1}>
          {activeTab === 1 && <StationsManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 2}>
          {activeTab === 2 && <ServicesManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 3}>
          {activeTab === 3 && <DirectoriesManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 4}>
          {activeTab === 4 && <UsersManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 5}>
          {activeTab === 5 && <VehiclesManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 6}>
          {activeTab === 6 && <AppointmentsManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 7}>
          {activeTab === 7 && <ServiceRecordsManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 8}>
          {activeTab === 8 && <PartsManagement />}
        </div>

        <div role="tabpanel" hidden={activeTab !== 9}>
          {activeTab === 9 && <InsuranceManagement />}
        </div>
      </Paper>
    </Container>
  );
};

export default AdminPanel;
