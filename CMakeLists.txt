# Distribution build: compiles the native host and installs it with the signed
# extension. Development uses `just`.
#
# The extension comes already signed (kryptopass-extension-*.crx of the release):
# browsers only accept it with the project's key, so it cannot be built here.
cmake_minimum_required(VERSION 3.24)
file(READ package.json KRYPTOPASS_PACKAGE)
string(JSON KRYPTOPASS_VERSION GET "${KRYPTOPASS_PACKAGE}" version)
project(kryptopass-extension VERSION ${KRYPTOPASS_VERSION} LANGUAGES CXX)

find_package(ECM 6.0 REQUIRED NO_MODULE)
list(APPEND CMAKE_MODULE_PATH ${ECM_MODULE_PATH})
include(KDEInstallDirs)
include(KDECMakeSettings)
find_package(Python3 3.11 REQUIRED COMPONENTS Interpreter)
find_program(CARGO_EXECUTABLE cargo REQUIRED)

set(KRYPTOPASS_EXTENSION_CRX "" CACHE FILEPATH "Signed extension of this same version (.crx)")
set(KRYPTOPASS_CARGO_ARGS "--locked" CACHE STRING
    "Extra cargo build arguments; packagers can add --offline or --frozen")
set(KRYPTOPASS_CARGO_TARGET_DIR ${CMAKE_CURRENT_BINARY_DIR}/cargo CACHE PATH
    "Cargo target directory; point it at an existing one to reuse its build")
separate_arguments(KRYPTOPASS_CARGO_ARGS_LIST UNIX_COMMAND "${KRYPTOPASS_CARGO_ARGS}")
set(KRYPTOPASS_HOST_PATH ${KRYPTOPASS_CARGO_TARGET_DIR}/release/kryptopass-extension-host)

if(NOT EXISTS "${KRYPTOPASS_EXTENSION_CRX}")
    message(FATAL_ERROR "Set KRYPTOPASS_EXTENSION_CRX to the signed extension of the release")
endif()
# Packagers often link their sources, and install() would copy the link.
file(REAL_PATH "${KRYPTOPASS_EXTENSION_CRX}" KRYPTOPASS_EXTENSION_FILE)
execute_process(
    COMMAND ${Python3_EXECUTABLE} -I tools/extension_info.py ${KRYPTOPASS_EXTENSION_FILE}
    WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}
    OUTPUT_VARIABLE KRYPTOPASS_EXTENSION_INFO
    OUTPUT_STRIP_TRAILING_WHITESPACE
    COMMAND_ERROR_IS_FATAL ANY)
string(JSON KRYPTOPASS_CRX_VERSION GET "${KRYPTOPASS_EXTENSION_INFO}" version)
if(NOT KRYPTOPASS_CRX_VERSION VERSION_EQUAL PROJECT_VERSION)
    message(FATAL_ERROR "The extension is ${KRYPTOPASS_CRX_VERSION}, not ${PROJECT_VERSION}")
endif()
file(WRITE ${CMAKE_CURRENT_BINARY_DIR}/extension.json "${KRYPTOPASS_EXTENSION_INFO}\n")

# Cargo tracks its own inputs, so the target always runs and rebuilds incrementally.
add_custom_target(kryptopass-extension-host ALL
    COMMAND ${CMAKE_COMMAND} -E env CARGO_TARGET_DIR=${KRYPTOPASS_CARGO_TARGET_DIR}
            ${CARGO_EXECUTABLE} build --release ${KRYPTOPASS_CARGO_ARGS_LIST}
    WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/host
    BYPRODUCTS ${KRYPTOPASS_HOST_PATH}
    USES_TERMINAL
    COMMENT "Building kryptopass-extension-host with Cargo")

# KryptoPass only trusts the host installed next to its own binary, and looks for
# the extension in the same prefix. Each user turns it on in Settings, Browsers.
install(PROGRAMS ${KRYPTOPASS_HOST_PATH} DESTINATION ${KDE_INSTALL_BINDIR})
install(FILES ${KRYPTOPASS_EXTENSION_FILE}
    DESTINATION ${KDE_INSTALL_DATADIR}/kryptopass/browser RENAME kryptopass.crx)
install(FILES ${CMAKE_CURRENT_BINARY_DIR}/extension.json
    DESTINATION ${KDE_INSTALL_DATADIR}/kryptopass/browser)
