package com.danasea.backend.modules.service.infrastructure.persistence.repositories;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import static org.assertj.core.api.Assertions.assertThat;

class EquipmentStoreTest {
    @Test
    void scopesFleetToVendorAndUsesHalfOpenMaintenanceWindows() {
        var db = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1"));
        db.execute("CREATE TABLE vendor_equipment(id UUID, vendor_id UUID, equipment_code VARCHAR, name VARCHAR, compatibility_group VARCHAR, capacity INT)");
        db.execute("CREATE TABLE equipment_maintenance(equipment_id UUID, starts_at TIMESTAMP, ends_at TIMESTAMP)");
        db.execute("CREATE TABLE services(id UUID, vendor_id UUID, name VARCHAR)");
        db.execute("CREATE TABLE service_slots(id UUID, service_id UUID, status VARCHAR)");
        db.execute("CREATE TABLE service_slot_units(id UUID, slot_id UUID, equipment_id UUID)");
        var store = new EquipmentStore(db);
        var owner = UUID.randomUUID();
        var other = UUID.randomUUID();
        var id = UUID.randomUUID();
        var start = LocalDateTime.of(2026, 12, 25, 8, 0);
        var end = start.plusHours(2);
        db.update("INSERT INTO vendor_equipment VALUES (?, ?, 'E1', 'Cano', 'BOAT', 3)", id, owner);
        assertThat(store.list(owner)).extracting(EquipmentStore.Equipment::status).containsExactly("OPERATIONAL");
        db.update("INSERT INTO equipment_maintenance VALUES (?, ?, ?)", id, start, end);
        assertThat(store.listAt(other, start)).isEmpty();
        assertThat(store.listAt(owner, start.minusSeconds(1)).get(0).status()).isEqualTo("OPERATIONAL");
        assertThat(store.listAt(owner, start).get(0).status()).isEqualTo("MAINTENANCE");
        assertThat(store.listAt(owner, start.plusMinutes(1)).get(0).status()).isEqualTo("MAINTENANCE");
        assertThat(store.listAt(owner, end).get(0).status()).isEqualTo("OPERATIONAL");
        assertThat(store.listAt(owner, end.plusDays(1)).get(0).status()).isEqualTo("OPERATIONAL");
    }

    @Test
    void createReturnsOperationalStatusAndListUsesInjectedClock() {
        var db = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1"));
        db.execute("CREATE TABLE vendor_equipment(id UUID, vendor_id UUID, equipment_code VARCHAR, name VARCHAR, compatibility_group VARCHAR, capacity INT)");
        db.execute("CREATE TABLE equipment_maintenance(equipment_id UUID, starts_at TIMESTAMP, ends_at TIMESTAMP)");
        db.execute("CREATE TABLE services(id UUID, vendor_id UUID, name VARCHAR)");
        db.execute("CREATE TABLE service_slots(id UUID, service_id UUID, status VARCHAR)");
        db.execute("CREATE TABLE service_slot_units(id UUID, slot_id UUID, equipment_id UUID)");
        var vendorId = UUID.randomUUID();
        var start = LocalDateTime.of(2026, 12, 25, 10, 0);
        var end = start.plusHours(2);

        var duringMaintenanceClock = Clock.fixed(
                start.plusMinutes(30).atZone(EquipmentStore.VIETNAM_ZONE).toInstant(),
                EquipmentStore.VIETNAM_ZONE);
        var afterMaintenanceClock = Clock.fixed(
                end.atZone(EquipmentStore.VIETNAM_ZONE).toInstant(),
                EquipmentStore.VIETNAM_ZONE);

        var storeDuring = new EquipmentStore(db, duringMaintenanceClock);
        var storeAfter = new EquipmentStore(db, afterMaintenanceClock);
        var mockJdbc = org.mockito.Mockito.mock(JdbcTemplate.class);
        org.mockito.Mockito.when(mockJdbc.queryForObject(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.eq(String.class),
                org.mockito.ArgumentMatchers.<Object[]>any()))
                .thenReturn("EQP-TEST0001");
        var created = new EquipmentStore(mockJdbc, duringMaintenanceClock)
                .create(vendorId, "Jetski 01", "JET_SKI", 2);
        assertThat(created.status()).isEqualTo(EquipmentStore.STATUS_OPERATIONAL);

        db.update("INSERT INTO vendor_equipment VALUES (?, ?, ?, ?, ?, ?)",
                created.id(), vendorId, created.equipmentCode(), created.name(), created.compatibilityGroup(), created.capacity());
        assertThat(storeDuring.list(vendorId)).extracting(EquipmentStore.Equipment::status)
                .containsExactly(EquipmentStore.STATUS_OPERATIONAL);

        db.update("INSERT INTO equipment_maintenance VALUES (?, ?, ?)", created.id(), start, end);
        assertThat(storeDuring.list(vendorId)).extracting(EquipmentStore.Equipment::status)
                .containsExactly(EquipmentStore.STATUS_MAINTENANCE);
        assertThat(storeAfter.list(vendorId)).extracting(EquipmentStore.Equipment::status)
                .containsExactly(EquipmentStore.STATUS_OPERATIONAL);
    }

    @Test
    void listPopulatesAssignedServicesFromActiveSlots() {
        var db = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1"));
        db.execute("CREATE TABLE vendor_equipment(id UUID, vendor_id UUID, equipment_code VARCHAR, name VARCHAR, compatibility_group VARCHAR, capacity INT)");
        db.execute("CREATE TABLE equipment_maintenance(equipment_id UUID, starts_at TIMESTAMP, ends_at TIMESTAMP)");
        db.execute("CREATE TABLE services(id UUID, vendor_id UUID, name VARCHAR)");
        db.execute("CREATE TABLE service_slots(id UUID, service_id UUID, status VARCHAR)");
        db.execute("CREATE TABLE service_slot_units(id UUID, slot_id UUID, equipment_id UUID)");

        var vendorId = UUID.randomUUID();
        var eqAssigned = UUID.randomUUID();
        var eqFree = UUID.randomUUID();
        var svcActive = UUID.randomUUID();
        var svcCancelled = UUID.randomUUID();
        var slotActive = UUID.randomUUID();
        var slotCancelled = UUID.randomUUID();

        db.update("INSERT INTO vendor_equipment VALUES (?, ?, 'EQP-1', 'A Cano', 'SPEEDBOAT', 10)", eqAssigned, vendorId);
        db.update("INSERT INTO vendor_equipment VALUES (?, ?, 'EQP-2', 'B Kayak', 'KAYAK', 2)", eqFree, vendorId);
        db.update("INSERT INTO services VALUES (?, ?, 'Tour Lặn San Hô')", svcActive, vendorId);
        db.update("INSERT INTO services VALUES (?, ?, 'Tour Đã Hủy')", svcCancelled, vendorId);
        db.update("INSERT INTO service_slots VALUES (?, ?, 'OPEN')", slotActive, svcActive);
        db.update("INSERT INTO service_slots VALUES (?, ?, 'CANCELLED')", slotCancelled, svcCancelled);
        db.update("INSERT INTO service_slot_units VALUES (?, ?, ?)", UUID.randomUUID(), slotActive, eqAssigned);
        db.update("INSERT INTO service_slot_units VALUES (?, ?, ?)", UUID.randomUUID(), slotCancelled, eqAssigned);

        var store = new EquipmentStore(db);
        var list = store.list(vendorId);
        assertThat(list).hasSize(2);
        assertThat(list.get(0).assignedServices()).containsExactly("Tour Lặn San Hô");
        assertThat(list.get(1).assignedServices()).isEmpty();
    }
}
