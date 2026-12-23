// Lightweight browser-native ZIP reader supporting Store (method 0) and Deflate (method 8)
// using the built-in DecompressionStream API (no external CDN dependency required).
// Extracts Power Automate flows from a Dataverse / Power Platform solution.zip file.

const findEndOfCentralDirectory = (oView) => {
  const iMinOffset = Math.max(0, oView.byteLength - 65557);
  for (let iPos = oView.byteLength - 22; iPos >= iMinOffset; iPos -= 1) {
    if (oView.getUint32(iPos, true) === 0x06054b50) {
      return iPos;
    }
  }
  return -1;
};

const inflateRaw = async (aCompressedBytes) => {
  if (typeof DecompressionStream !== 'undefined') {
    const oStream = new DecompressionStream('deflate-raw');
    const oWriter = oStream.writable.getWriter();
    oWriter.write(aCompressedBytes);
    oWriter.close();
    const oResponse = new Response(oStream.readable);
    const oBuffer = await oResponse.arrayBuffer();
    return new Uint8Array(oBuffer);
  }
  // Node.js fallback for unit testing
  const oZlib = await import('node:zlib');
  return new Uint8Array(oZlib.inflateRawSync(Buffer.from(aCompressedBytes)));
};

const readZipEntries = async (oArrayBuffer) => {
  const oBytes = new Uint8Array(oArrayBuffer);
  const oView = new DataView(oBytes.buffer, oBytes.byteOffset, oBytes.byteLength);
  const oDecoder = new TextDecoder('utf-8');

  const iEocdOffset = findEndOfCentralDirectory(oView);
  if (iEocdOffset < 0) {
    throw new Error('Invalid ZIP file: End of Central Directory record not found.');
  }

  const iEntryCount = oView.getUint16(iEocdOffset + 10, true);
  let iOffset = oView.getUint32(iEocdOffset + 16, true);
  const aEntries = [];

  for (let iIndex = 0; iIndex < iEntryCount; iIndex += 1) {
    if (oView.getUint32(iOffset, true) !== 0x02014b50) {
      break;
    }
    const iMethod = oView.getUint16(iOffset + 10, true);
    const iCompressedSize = oView.getUint32(iOffset + 20, true);
    const iUncompressedSize = oView.getUint32(iOffset + 24, true);
    const iNameLength = oView.getUint16(iOffset + 28, true);
    const iExtraLength = oView.getUint16(iOffset + 30, true);
    const iCommentLength = oView.getUint16(iOffset + 32, true);
    const iLocalHeaderOffset = oView.getUint32(iOffset + 42, true);

    const sFileName = oDecoder.decode(oBytes.subarray(iOffset + 46, iOffset + 46 + iNameLength));

    const getBytes = async () => {
      const iLocalNameLen = oView.getUint16(iLocalHeaderOffset + 26, true);
      const iLocalExtraLen = oView.getUint16(iLocalHeaderOffset + 28, true);
      const iDataStart = iLocalHeaderOffset + 30 + iLocalNameLen + iLocalExtraLen;
      const aSlice = oBytes.subarray(iDataStart, iDataStart + iCompressedSize);
      if (iMethod === 0) {
        return aSlice;
      }
      if (iMethod === 8) {
        return inflateRaw(aSlice);
      }
      throw new Error(`Unsupported ZIP compression method (${iMethod}) for ${sFileName}.`);
    };

    const getText = async () => {
      const aData = await getBytes();
      return oDecoder.decode(aData);
    };

    aEntries.push({
      name: sFileName,
      method: iMethod,
      compressedSize: iCompressedSize,
      uncompressedSize: iUncompressedSize,
      isDirectory: sFileName.endsWith('/'),
      getBytes,
      getText
    });

    iOffset += 46 + iNameLength + iExtraLength + iCommentLength;
  }

  return aEntries;
};

const parseSolutionDisplayNames = (sSolutionXml) => {
  const oNamesByFile = {};
  let sSolutionName = '';
  let sSolutionVersion = '';
  if (!sSolutionXml) {
    return { sSolutionName, sSolutionVersion, oNamesByFile };
  }
  const aSolNameMatch = sSolutionXml.match(/<LocalizedName[^>]*description="([^"]+)"/i)
    || sSolutionXml.match(/<UniqueName>([^<]+)<\/UniqueName>/i);
  if (aSolNameMatch) {
    sSolutionName = aSolNameMatch[1];
  }
  const aVerMatch = sSolutionXml.match(/<Version>([^<]+)<\/Version>/i);
  if (aVerMatch) {
    sSolutionVersion = aVerMatch[1];
  }
  return { sSolutionName, sSolutionVersion, oNamesByFile };
};

const parseWorkflowNamesFromCustomizations = (sCustomizationsXml) => {
  const oMap = {};
  if (!sCustomizationsXml) {
    return oMap;
  }
  const oRegex = /<Workflow[^>]*Name="([^"]+)"[\s\S]*?<JsonFileName>([^<]+)<\/JsonFileName>/gi;
  let aMatch = oRegex.exec(sCustomizationsXml);
  while (aMatch) {
    const sDisplayName = aMatch[1];
    const sJsonFile = aMatch[2].replace(/^\/+/, '').toLowerCase();
    oMap[sJsonFile] = sDisplayName;
    aMatch = oRegex.exec(sCustomizationsXml);
  }
  return oMap;
};

const toArrayBuffer = async (vInput) => {
  if (!vInput) {
    throw new Error('A solution.zip File, Blob, ArrayBuffer, or Uint8Array is required.');
  }
  if (vInput instanceof ArrayBuffer) {
    return vInput;
  }
  if (ArrayBuffer.isView(vInput)) {
    return vInput.buffer.slice(vInput.byteOffset, vInput.byteOffset + vInput.byteLength);
  }
  if (typeof vInput.arrayBuffer === 'function') {
    return vInput.arrayBuffer();
  }
  throw new Error('Unsupported ZIP input type. Pass a File, Blob, ArrayBuffer, or Uint8Array.');
};

const extractFlowsFromSolutionZip = async (vZipInput) => {
  const oArrayBuffer = await toArrayBuffer(vZipInput);
  const aEntries = await readZipEntries(oArrayBuffer);

  let sSolutionXml = '';
  let sCustomizationsXml = '';
  const aJsonCandidates = [];

  for (let iIndex = 0; iIndex < aEntries.length; iIndex += 1) {
    const oEntry = aEntries[iIndex];
    if (oEntry.isDirectory) {
      continue;
    }
    const sLower = oEntry.name.toLowerCase();
    if (sLower === 'solution.xml' || sLower.endsWith('/solution.xml')) {
      try {
        sSolutionXml = await oEntry.getText();
      } catch (oErr) {
        // Non-fatal
      }
    } else if (sLower === 'customizations.xml' || sLower.endsWith('/customizations.xml')) {
      try {
        sCustomizationsXml = await oEntry.getText();
      } catch (oErr) {
        // Non-fatal
      }
    } else if (sLower.endsWith('.json')) {
      aJsonCandidates.push(oEntry);
    }
  }

  const { sSolutionName, sSolutionVersion } = parseSolutionDisplayNames(sSolutionXml);
  const oDisplayNameMap = parseWorkflowNamesFromCustomizations(sCustomizationsXml);
  const aFlows = [];

  for (let iIndex = 0; iIndex < aJsonCandidates.length; iIndex += 1) {
    const oEntry = aJsonCandidates[iIndex];
    const sLowerPath = oEntry.name.replace(/^\/+/, '').toLowerCase();

    // Prioritize Workflows/*.json and definition.json files, and validate structure
    try {
      const sRawText = await oEntry.getText();
      const sCleanText = sRawText.replace(/^\uFEFF/, '').trim();
      if (!sCleanText.startsWith('{')) {
        continue;
      }
      const oParsed = JSON.parse(sCleanText);
      const oDef = (oParsed.properties && oParsed.properties.definition)
        || oParsed.definition
        || (oParsed.triggers || oParsed.actions ? oParsed : null);

      if (!oDef || (!oDef.triggers && !oDef.actions)) {
        continue;
      }

      const sFileBase = oEntry.name.split('/').pop().replace(/\.json$/i, '');
      const sCleanBase = sFileBase.replace(/-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i, '');
      const sDisplayName = oDisplayNameMap[sLowerPath]
        || (oParsed.properties && oParsed.properties.displayName)
        || oParsed.displayName
        || sCleanBase.replace(/[_-]+/g, ' ').trim()
        || sFileBase;

      const iActionCount = oDef.actions ? Object.keys(oDef.actions).length : 0;
      const aTriggerNames = oDef.triggers ? Object.keys(oDef.triggers) : [];

      aFlows.push({
        id: `${iIndex}_${sFileBase}`,
        fileName: oEntry.name,
        displayName: sDisplayName,
        triggerName: aTriggerNames[0] ? aTriggerNames[0].replace(/_/g, ' ') : 'No Trigger',
        topLevelActions: iActionCount,
        definition: oParsed
      });
    } catch (oErr) {
      // Skip non-flow JSON files silently
    }
  }

  return {
    solutionName: sSolutionName || 'Uploaded Solution',
    solutionVersion: sSolutionVersion || '',
    totalFiles: aEntries.length,
    flows: aFlows
  };
};

// Minimal ZIP builder (Store method 0) for creating sample solution.zip files for tests & demos
const crc32 = (aBytes) => {
  let iCrc = 0xFFFFFFFF;
  for (let iIndex = 0; iIndex < aBytes.length; iIndex += 1) {
    iCrc ^= aBytes[iIndex];
    for (let iBit = 0; iBit < 8; iBit += 1) {
      iCrc = (iCrc >>> 1) ^ (0xEDB88320 & -(iCrc & 1));
    }
  }
  return (iCrc ^ 0xFFFFFFFF) >>> 0;
};

const createStoredZip = (aFiles) => {
  const oEncoder = new TextEncoder();
  const aLocalParts = [];
  const aCentralParts = [];
  let iOffset = 0;

  aFiles.forEach((oFile) => {
    const aNameBytes = oEncoder.encode(oFile.name);
    const aContentBytes = typeof oFile.content === 'string'
      ? oEncoder.encode(oFile.content)
      : new Uint8Array(oFile.content);
    const iCrc = crc32(aContentBytes);

    const aLocalHeader = new Uint8Array(30 + aNameBytes.length);
    const oLocalView = new DataView(aLocalHeader.buffer);
    oLocalView.setUint32(0, 0x04034b50, true);
    oLocalView.setUint16(4, 20, true);
    oLocalView.setUint16(6, 0, true);
    oLocalView.setUint16(8, 0, true);
    oLocalView.setUint16(10, 0, true);
    oLocalView.setUint16(12, 0, true);
    oLocalView.setUint32(14, iCrc, true);
    oLocalView.setUint32(18, aContentBytes.length, true);
    oLocalView.setUint32(22, aContentBytes.length, true);
    oLocalView.setUint16(26, aNameBytes.length, true);
    oLocalView.setUint16(28, 0, true);
    aLocalHeader.set(aNameBytes, 30);

    aLocalParts.push(aLocalHeader, aContentBytes);

    const aCentralHeader = new Uint8Array(46 + aNameBytes.length);
    const oCentralView = new DataView(aCentralHeader.buffer);
    oCentralView.setUint32(0, 0x02014b50, true);
    oCentralView.setUint16(4, 20, true);
    oCentralView.setUint16(6, 20, true);
    oCentralView.setUint16(8, 0, true);
    oCentralView.setUint16(10, 0, true);
    oCentralView.setUint16(12, 0, true);
    oCentralView.setUint16(14, 0, true);
    oCentralView.setUint32(16, iCrc, true);
    oCentralView.setUint32(20, aContentBytes.length, true);
    oCentralView.setUint32(24, aContentBytes.length, true);
    oCentralView.setUint16(28, aNameBytes.length, true);
    oCentralView.setUint16(30, 0, true);
    oCentralView.setUint16(32, 0, true);
    oCentralView.setUint16(34, 0, true);
    oCentralView.setUint16(36, 0, true);
    oCentralView.setUint32(38, 0, true);
    oCentralView.setUint32(42, iOffset, true);
    aCentralHeader.set(aNameBytes, 46);

    aCentralParts.push(aCentralHeader);
    iOffset += aLocalHeader.length + aContentBytes.length;
  });

  const iCentralSize = aCentralParts.reduce((iSum, aPart) => iSum + aPart.length, 0);
  const aEocd = new Uint8Array(22);
  const oEocdView = new DataView(aEocd.buffer);
  oEocdView.setUint32(0, 0x06054b50, true);
  oEocdView.setUint16(4, 0, true);
  oEocdView.setUint16(6, 0, true);
  oEocdView.setUint16(8, aFiles.length, true);
  oEocdView.setUint16(10, aFiles.length, true);
  oEocdView.setUint32(12, iCentralSize, true);
  oEocdView.setUint32(16, iOffset, true);
  oEocdView.setUint16(20, 0, true);

  const iTotalLength = iOffset + iCentralSize + aEocd.length;
  const aOut = new Uint8Array(iTotalLength);
  let iCursor = 0;
  [...aLocalParts, ...aCentralParts, aEocd].forEach((aChunk) => {
    aOut.set(aChunk, iCursor);
    iCursor += aChunk.length;
  });
  return aOut.buffer;
};

// Standalone convenience function: unzips a Power Platform solution.zip (File, Blob, ArrayBuffer, or Uint8Array)
// and returns an array of extracted flow objects ready to pass into renderFlowDiagram().
const unzipSolutionFlows = async (vZipInput) => {
  const oSolution = await extractFlowsFromSolutionZip(vZipInput);
  return oSolution.flows.map((oFlow) => ({
    ...oFlow,
    solutionName: oSolution.solutionName,
    solutionVersion: oSolution.solutionVersion
  }));
};

export {
  readZipEntries,
  extractFlowsFromSolutionZip,
  unzipSolutionFlows,
  createStoredZip
};
