package com.danasea.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@Testcontainers(disabledWithoutDocker = true)
class ServiceDescriptionMigrationIntegrationTest {

    @Container
    static final GenericContainer<?> POSTGRES =
            new GenericContainer<>(DockerImageName.parse("postgres:17-alpine"))
                    .withEnv("POSTGRES_DB", "migration_test")
                    .withEnv("POSTGRES_USER", "migration_user")
                    .withEnv("POSTGRES_PASSWORD", "migration_password")
                    .withExposedPorts(5432)
                    .waitingFor(Wait.forListeningPort());

    private static void waitForPostgres(String url, String user, String password) throws Exception {
        long deadline = System.currentTimeMillis() + 60_000;
        Exception lastEx = null;
        while (System.currentTimeMillis() < deadline) {
            try (Connection conn = DriverManager.getConnection(url, user, password);
                 Statement stmt = conn.createStatement()) {
                stmt.execute("SELECT 1");
                return;
            } catch (Exception e) {
                lastEx = e;
                Thread.sleep(250);
            }
        }
        throw new IllegalStateException("PostgreSQL did not become ready in time", lastEx);
    }

    @Test
    void upgradeFromV65ToV66PreservesDataSearchVectorAndGinIndex() throws Exception {
        String url = "jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getFirstMappedPort() + "/migration_test";
        waitForPostgres(url, "migration_user", "migration_password");

        String schema = "v65_to_v66_upgrade";
        Flyway.configure()
                .dataSource(url, "migration_user", "migration_password")
                .schemas(schema)
                .defaultSchema(schema)
                .locations("classpath:db/migration")
                .target("65")
                .load()
                .migrate();

        UUID serviceId = UUID.fromString("00000000-0000-0000-0000-000000000066");
        String legacyVi = "Lặn ngắm san hô bán đảo Sơn Trà cùng hướng dẫn viên bản địa.";
        String legacyEn = "Guided coral reef snorkeling tour around Son Tra Peninsula.";
        String expectedSearchVector;

        try (var conn = DriverManager.getConnection(url, "migration_user", "migration_password");
             var stmt = conn.createStatement()) {
            stmt.execute("SET search_path TO " + schema);
            stmt.executeUpdate(
                    "INSERT INTO services(id, name, name_en, description, description_en, price, status, created_at, updated_at) VALUES "
                            + "('" + serviceId + "', 'Tour lặn Sơn Trà', 'Son Tra Snorkeling', '"
                            + legacyVi + "', '" + legacyEn + "', 650000, 'PUBLISHED', now(), now())");
            try (var rs = stmt.executeQuery(
                    "SELECT search_vector::text FROM services WHERE id = '" + serviceId + "'")) {
                assertTrue(rs.next());
                expectedSearchVector = rs.getString(1);
            }
        }

        var migrateResult = Flyway.configure()
                .dataSource(url, "migration_user", "migration_password")
                .schemas(schema)
                .defaultSchema(schema)
                .locations("classpath:db/migration")
                .load()
                .migrate();
        assertTrue(migrateResult.success);

        try (var conn = DriverManager.getConnection(url, "migration_user", "migration_password");
             var stmt = conn.createStatement()) {
            stmt.execute("SET search_path TO " + schema);
            try (var rs = stmt.executeQuery("""
                    SELECT format_type(atttypid, atttypmod), attname
                    FROM pg_attribute
                    WHERE attrelid = 'services'::regclass
                      AND attname IN ('description', 'description_en')
                    ORDER BY attname
                    """)) {
                assertTrue(rs.next());
                assertEquals("description", rs.getString(2));
                assertEquals("text", rs.getString(1));
                assertTrue(rs.next());
                assertEquals("description_en", rs.getString(2));
                assertEquals("text", rs.getString(1));
            }

            try (var rs = stmt.executeQuery(
                    "SELECT description, description_en, search_vector::text, "
                            + "search_vector @@ plainto_tsquery('simple', 'san hô'), "
                            + "search_vector @@ plainto_tsquery('simple', 'coral snorkeling') "
                            + "FROM services WHERE id = '" + serviceId + "'")) {
                assertTrue(rs.next());
                assertEquals(legacyVi, rs.getString(1));
                assertEquals(legacyEn, rs.getString(2));
                assertEquals(expectedSearchVector, rs.getString(3));
                assertTrue(rs.getBoolean(4));
                assertTrue(rs.getBoolean(5));
            }

            try (var rs = stmt.executeQuery("""
                    SELECT i.indisvalid, pg_get_indexdef(i.indexrelid)
                    FROM pg_index i
                    JOIN pg_class c ON c.oid = i.indexrelid
                    WHERE i.indrelid = 'services'::regclass AND c.relname = 'idx_services_search_vector'
                    """)) {
                assertTrue(rs.next());
                assertTrue(rs.getBoolean(1));
                assertTrue(rs.getString(2).contains("USING gin (search_vector)"));
            }
        }
    }

    @Test
    void cleanDatabaseMigratesToV66AndAcceptsLongMultilineDescriptions() throws Exception {
        String url = "jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getFirstMappedPort() + "/migration_test";
        waitForPostgres(url, "migration_user", "migration_password");

        String schema = "clean_v66";
        var flyway = Flyway.configure()
                .dataSource(url, "migration_user", "migration_password")
                .schemas(schema)
                .defaultSchema(schema)
                .target("66")
                .locations("classpath:db/migration")
                .load();
        assertTrue(flyway.migrate().success);
        assertEquals("66", flyway.info().current().getVersion().getVersion());

        String longVi = "Trải nghiệm biển Đà Nẵng.\n\nĐiểm nổi bật:\n- Khởi hành đúng giờ.\n" + "a".repeat(1400) + " danaseacleanvi";
        String longEn = "Da Nang ocean tour.\n\nHighlights:\n- On-time departure.\n" + "b".repeat(1400) + " danaseacleanen";

        try (var conn = DriverManager.getConnection(url, "migration_user", "migration_password");
             var stmt = conn.createStatement()) {
            conn.setSchema(schema);
            stmt.execute("SET search_path TO " + schema);
            try (var ps = conn.prepareStatement(
                    "INSERT INTO services(id, name, description, description_en, price, status, created_at, updated_at) "
                            + "VALUES (?, 'Clean V66 Test', ?, ?, 500000, 'PUBLISHED', now(), now())")) {
                UUID id = UUID.randomUUID();
                ps.setObject(1, id);
                ps.setString(2, longVi);
                ps.setString(3, longEn);
                ps.executeUpdate();

                try (var rs = stmt.executeQuery(
                        "SELECT description, search_vector @@ plainto_tsquery('simple', 'danaseacleanvi'), "
                                + "search_vector @@ plainto_tsquery('simple', 'danaseacleanen') "
                                + "FROM services WHERE id = '" + id + "'")) {
                    assertTrue(rs.next());
                    assertEquals(longVi, rs.getString(1));
                    assertTrue(rs.getBoolean(2));
                    assertTrue(rs.getBoolean(3));
                }
            }
        }
    }
}
