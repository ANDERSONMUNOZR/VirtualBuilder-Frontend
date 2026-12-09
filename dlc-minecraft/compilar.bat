@echo off
rem Compila el plugin del DLC (Java) y lo copia a la carpeta plugins del servidor de Minecraft.
rem Requisitos: JDK 17 (javac y jar) y haber encendido el servidor una vez (crea la carpeta "libraries").
cd /d "%~dp0"
set SERVIDOR=..\..\servidor-minecraft

if not exist "%SERVIDOR%\libraries" (
  echo No encuentro %SERVIDOR%\libraries. Enciende el servidor una vez con iniciar.bat y vuelve a intentarlo.
  pause
  exit /b 1
)

rem 1. Carpeta de trabajo limpia
if exist build rmdir /s /q build
mkdir build\classes
mkdir build\lib

rem 2. Librerias del servidor (API de Paper y sus dependencias) en una sola carpeta para el classpath
for /r "%SERVIDOR%\libraries" %%f in (*.jar) do copy /y "%%f" build\lib\ >nul

rem 3. Compilar
javac -encoding UTF-8 --release 17 -cp "build\lib\*" -d build\classes src\virtualbuilder\*.java
if errorlevel 1 (
  echo.
  echo *** Hubo errores al compilar. Revisa los mensajes de arriba. ***
  pause
  exit /b 1
)

rem 4. Empaquetar: el .jar lleva las clases y plugin.yml
copy /y src\plugin.yml build\classes\ >nul
jar --create --file build\VirtualBuilder.jar -C build\classes .

rem 5. Copiar al servidor (si esta encendido, reinicialo para cargar la version nueva)
if not exist "%SERVIDOR%\plugins" mkdir "%SERVIDOR%\plugins"
copy /y build\VirtualBuilder.jar "%SERVIDOR%\plugins\VirtualBuilder.jar" >nul
echo.
echo Listo: plugin copiado a %SERVIDOR%\plugins\VirtualBuilder.jar
echo Si el servidor estaba encendido, escribe "stop" y vuelve a abrir iniciar.bat.
if "%1" neq "--sin-pausa" pause
