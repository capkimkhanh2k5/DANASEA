FROM maven:3.9.16-eclipse-temurin-21-alpine@sha256:308cba8b638ed7e4658cea3f8399066219466211c805f6d5728c3c9c7614661b AS build

WORKDIR /app

COPY pom.xml ./
RUN mvn dependency:go-offline

COPY src ./src
RUN mvn clean package -DskipTests


FROM eclipse-temurin:21-jre-jammy@sha256:a1f290685211bdddc1bae17d9de360807e6e2c21db84111d9420416786905e9c

WORKDIR /app

# Disable retries until APT is patched for CVE-2026-109518, then patch OS packages including glibc (CVE-2026-136270).
RUN apt-get -o Acquire::Retries=0 update && \
    apt-get -o Acquire::Retries=0 install -y --only-upgrade apt libapt-pkg6.0 && \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' apt)" ge 2.4.15ubuntu0.1 && \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libapt-pkg6.0)" ge 2.4.15ubuntu0.1 && \
    DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends && \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libc6)" ge 2.35-0ubuntu3.19 && \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libc-bin)" ge 2.35-0ubuntu3.19 && \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' locales)" ge 2.35-0ubuntu3.19 && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends curl && \
    rm -rf /var/lib/apt/lists/* && \
    dpkg --purge apt libapt-pkg6.0

RUN groupadd --system spring && \
    useradd --system --gid spring --home-dir /app --shell /usr/sbin/nologin spring

COPY --from=build --chown=spring:spring /app/target/*.jar app.jar

EXPOSE 8080

USER spring

ENTRYPOINT ["java", "-jar", "app.jar"]
