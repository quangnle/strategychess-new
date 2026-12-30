@echo off
setlocal
title Taki tu dau
cd /d "%~dp0"

if not exist CAU-HINH.txt goto unpack
if not exist Cargo.toml goto unpack
for /f "usebackq eol=# tokens=1,2 delims== " %%a in ("CAU-HINH.txt") do set "CFG_%%a=%%b"
set MISSING=
if not defined CFG_SO_VAN set MISSING=SO_VAN
if not defined CFG_SO_THE_CO_MOI_LUOT set MISSING=SO_THE_CO_MOI_LUOT
if not defined CFG_SEED set MISSING=SEED
if not defined CFG_FILE set MISSING=FILE
if defined MISSING (
    echo Trong CAU-HINH.txt thieu %MISSING%.
    goto failed
)
set "OUT=%CFG_FILE%"
set JOBS=
if defined CFG_SO_VAN_CUNG_LUC set "JOBS=--jobs %CFG_SO_VAN_CUNG_LUC%"

rem One file never mixes games made with different settings
set "NOW=seed %CFG_SEED%, %CFG_SO_THE_CO_MOI_LUOT% the co moi luot"
set "WAS=%NOW%"
if exist "%OUT%" if exist "%OUT%.cau-hinh" set /p WAS=<"%OUT%.cau-hinh"
if not "%WAS%"=="%NOW%" (
    echo %OUT% da duoc tao voi: %WAS%
    echo CAU-HINH.txt bay gio la: %NOW%
    echo Hay doi FILE sang ten khac, hoac tra lai cau hinh cu.
    goto failed
)

set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
set TOOLCHAIN=stable-x86_64-pc-windows-gnu
set EXE=target\release\taki-bot.exe

if exist "%EXE%" goto play

where rustup >nul 2>nul
if not errorlevel 1 goto toolchain
echo Chua co Rust. Dang tai bo cai tu https://win.rustup.rs ...
curl.exe -fL -o rustup-init.exe https://win.rustup.rs/x86_64
if errorlevel 1 goto failed
rustup-init.exe -y --profile minimal --default-host x86_64-pc-windows-gnu
if errorlevel 1 goto failed

:toolchain
echo Dang chuan bi Rust ...
rustup toolchain install %TOOLCHAIN% --profile minimal --no-self-update
if errorlevel 1 goto failed

echo Dang build bot ...
set "RUSTFLAGS=-C target-cpu=native"
cargo +%TOOLCHAIN% build --release --locked --no-default-features
if errorlevel 1 goto failed

:play
echo.
echo Bat dau tu dau %CFG_SO_VAN% van, %NOW%. Dong cua so luc nao cung duoc, chay lai file nay de tiep tuc.
echo.
>"%OUT%.cau-hinh" echo %NOW%
"%EXE%" selfplay --games %CFG_SO_VAN% --seed %CFG_SEED% --nodes %CFG_SO_THE_CO_MOI_LUOT% %JOBS% --out "%OUT%" --resume
if errorlevel 1 goto failed

echo.
echo XONG. Chep file nay ve may Mac:
echo   %CD%\%OUT%
pause
exit /b 0

:unpack
echo Hay giai nen ca goi ra mot thu muc roi chay lai.

:failed
echo.
echo CO LOI. Chup lai man hinh nay de xem nguyen nhan.
pause
exit /b 1
