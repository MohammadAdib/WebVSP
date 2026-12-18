# Lets STEPcode build for WebAssembly. Run as the STEPcode external project's patch step
# (Libraries/cmake/External_STEPCode.cmake): cmake -DSC_SRC=<STEPcode source dir> -P stepcode_node.cmake
#
# STEPcode builds two tools of its own and runs them as it builds: the schema scanner (while it
# configures: which C++ files a schema becomes) and exp2cxx (while it builds: those files, from
# the EXPRESS schema). Built with Emscripten they are JavaScript and WebAssembly, so they're run
# with Node (CMAKE_CROSSCOMPILING_EMULATOR, which Emscripten's toolchain sets) and linked to use
# the computer's own file system (NODERAWFS), with a larger stack for the parser and memory that
# can grow. Each file is patched from its original, kept beside it as .orig, so running this
# again (after changing it, say) gives the same result.

if(NOT SC_SRC)
  message(FATAL_ERROR "stepcode_node: SC_SRC (STEPcode's source dir) is not set")
endif()

set(node_flags " -sNODERAWFS=1 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sSTACK_SIZE=16MB -sEXIT_RUNTIME=1")

# A file of STEPcode's as it came (keeping the original the first time).
function(sc_read file out)
  set(path "${SC_SRC}/${file}")
  if(NOT EXISTS "${path}.orig")
    configure_file("${path}" "${path}.orig" COPYONLY)
  endif()
  file(READ "${path}.orig" text)
  set(${out} "${text}" PARENT_SCOPE)
endfunction()

# Replaces `from` with `to` in a file's text (from must be there). With a second pair, replaces
# that instead when the first isn't there (STEPcode's versions differ: OpenVSP 3.55's and 3.43's).
function(sc_replace var file from to)
  string(FIND "${${var}}" "${from}" at)
  if(at EQUAL -1 AND ARGC GREATER 5)
    set(from "${ARGV4}")
    set(to "${ARGV5}")
    string(FIND "${${var}}" "${from}" at)
  endif()
  if(at EQUAL -1)
    message(FATAL_ERROR "stepcode_node: not found in ${file}:\n${from}")
  endif()
  string(REPLACE "${from}" "${to}" text "${${var}}")
  set(${var} "${text}" PARENT_SCOPE)
endfunction()

# STEPcode compiles strictly to the language standards (no compiler extensions), and Emscripten's
# C library then leaves out the POSIX and BSD functions it uses (isascii, strdup...), which other C
# libraries declare anyway: ask for them, for every directory (before any is added).
set(f CMakeLists.txt)
sc_read(${f} text)
sc_replace(text ${f}
  [=[project(SC)]=]
  [=[project(SC)
if(EMSCRIPTEN)
  add_definitions(-D_DEFAULT_SOURCE)
endif()]=])
file(WRITE "${SC_SRC}/${f}" "${text}")

# The schema scanner: run with Node, from its .js, and installed as that.
set(f cmake/schema_scanner/schemaScanner.cmake)
sc_read(${f} text)
sc_replace(text ${f}
  [=[execute_process(COMMAND ${SCANNER_OUT_DIR}/schema_scanner ${SCHEMA_FILE}]=]
  [=[execute_process(COMMAND ${CMAKE_CROSSCOMPILING_EMULATOR} ${SCANNER_OUT_DIR}/schema_scanner${CMAKE_EXECUTABLE_SUFFIX} ${SCHEMA_FILE}]=])
sc_replace(text ${f}
  [=[install(PROGRAMS ${SCANNER_OUT_DIR}/schema_scanner DESTINATION]=]
  [=[install(PROGRAMS ${SCANNER_OUT_DIR}/schema_scanner${CMAKE_EXECUTABLE_SUFFIX} DESTINATION]=])
file(WRITE "${SC_SRC}/${f}" "${text}")

set(f cmake/schema_scanner/CMakeLists.txt)
sc_read(${f} text)
sc_replace(text ${f}
  [=[add_executable(schema_scanner ${schema_scanner_src})]=]
  "add_executable(schema_scanner \${schema_scanner_src})
if(EMSCRIPTEN)
  set_property(TARGET schema_scanner APPEND_STRING PROPERTY LINK_FLAGS \"${node_flags}\")
endif()")
file(WRITE "${SC_SRC}/${f}" "${text}")

# exp2cxx: run with Node (SC_Run_exp2cxx.cmake gets the emulator as EMU), and linked the same way.
set(f cmake/SC_CXX_schema_macros.cmake)
sc_read(${f} text)
sc_replace(text ${f}
  [=[COMMAND ${CMAKE_COMMAND} -DEXE=\"$<TARGET_FILE:exp2cxx>\"]=]
  [=[COMMAND ${CMAKE_COMMAND} -DEMU=\"${CMAKE_CROSSCOMPILING_EMULATOR}\" -DEXE=\"$<TARGET_FILE:exp2cxx>\"]=])
file(WRITE "${SC_SRC}/${f}" "${text}")

set(f cmake/SC_Run_exp2cxx.cmake)
sc_read(${f} text)
sc_replace(text ${f}
  [=[    ${EXE} -k ${CHUNK_SIZE}]=]
  [=[    ${EMU} ${EXE} -k ${CHUNK_SIZE}]=]
  [=[execute_process(COMMAND ${EXE} ${EXP}]=]
  [=[execute_process(COMMAND ${EMU} ${EXE} ${EXP}]=])
file(WRITE "${SC_SRC}/${f}" "${text}")

set(f src/exp2cxx/CMakeLists.txt)
sc_read(${f} text)
file(WRITE "${SC_SRC}/${f}" "${text}
if(EMSCRIPTEN)
  set_property(TARGET exp2cxx APPEND_STRING PROPERTY LINK_FLAGS \"${node_flags}\")
endif()
")
