const crypto = require('crypto');
const { getDb } = require('../db/d1');
const serviceRecordController = require('../controllers/serviceRecordController');

describe('ServiceRecordController - master & client access', () => {
  const makeRes = () => {
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
    };
    response.status.mockReturnValue(response);
    return response;
  };

  test('master can create, fetch, and delete a service record for a client vehicle', async () => {
    const db = await getDb();
    const now = new Date().toISOString();
    const clientId = crypto.randomUUID();
    const masterId = crypto.randomUUID();
    const vehicleId = crypto.randomUUID();
    const vin = `VIN-${crypto.randomUUID()}`;

    await db
      .prepare(
        'INSERT INTO users (id, email, password, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(clientId, `client-${clientId}@example.com`, 'hashed', 'client', now, now);

    await db
      .prepare(
        'INSERT INTO users (id, email, password, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(masterId, `master-${masterId}@example.com`, 'hashed', 'master', now, now);

    await db
      .prepare(
        'INSERT INTO vehicles (id, user_id, vin, make, model, year, license_plate, mileage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(vehicleId, clientId, vin, 'Audi', 'A4', 2019, 'AA1111BB', 100000, now, now);

    // 1. Master creates record for client's vehicle without passing user_id
    const createReq = {
      user: { id: masterId, role: 'master' },
      body: {
        vehicle_id: vehicleId,
        service_type: 'Заміна масла',
        description: 'ТО 100000',
        mileage: 100500,
        service_date: now,
        performed_by: 'Майстер Олександр',
        cost: 2500,
      },
    };
    const createRes = makeRes();
    await serviceRecordController.addServiceRecord(createReq, createRes);

    expect(createRes.status).toHaveBeenCalledWith(201);
    const createdRecord = createRes.json.mock.calls[0][0];
    expect(createdRecord).toBeTruthy();
    expect(createdRecord.vehicle_id).toBe(vehicleId);
    expect(createdRecord.user_id).toBe(clientId);

    // 2. Master fetches created record by id and receives vehicle_vin
    const getReq = {
      user: { id: masterId, role: 'master' },
      params: { id: createdRecord.id },
    };
    const getRes = makeRes();
    await serviceRecordController.getServiceRecordById(getReq, getRes);

    const fetchedRecord = getRes.json.mock.calls[0][0];
    expect(fetchedRecord.id).toBe(createdRecord.id);
    expect(fetchedRecord.vehicle_vin).toBe(vin);
    expect(fetchedRecord.vehicles?.vin).toBe(vin);

    // 3. Another client cannot fetch this record
    const otherClientRes = makeRes();
    await serviceRecordController.getServiceRecordById(
      { user: { id: crypto.randomUUID(), role: 'client' }, params: { id: createdRecord.id } },
      otherClientRes
    );
    expect(otherClientRes.status).toHaveBeenCalledWith(404);

    // 4. Master deletes the record
    const deleteRes = makeRes();
    await serviceRecordController.deleteServiceRecord(
      { user: { id: masterId, role: 'master' }, params: { id: createdRecord.id } },
      deleteRes
    );
    expect(deleteRes.json).toHaveBeenCalledWith({ msg: 'Service record removed' });
  });

  test('client cannot add a service record for another user vehicle', async () => {
    const db = await getDb();
    const now = new Date().toISOString();
    const ownerId = crypto.randomUUID();
    const strangerId = crypto.randomUUID();
    const vehicleId = crypto.randomUUID();
    const vin = `VIN-${crypto.randomUUID()}`;

    await db
      .prepare(
        'INSERT INTO users (id, email, password, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(ownerId, `owner-${ownerId}@example.com`, 'hashed', 'client', now, now);

    await db
      .prepare(
        'INSERT INTO vehicles (id, user_id, vin, make, model, year, mileage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(vehicleId, ownerId, vin, 'BMW', 'X3', 2021, 50000, now, now);

    const res = makeRes();
    await serviceRecordController.addServiceRecord(
      {
        user: { id: strangerId, role: 'client' },
        body: {
          vehicle_id: vehicleId,
          service_type: 'Діагностика',
          mileage: 50100,
          service_date: now,
        },
      },
      res
    );

    expect(res.status).toHaveBeenCalledWith(404);
  });
});
