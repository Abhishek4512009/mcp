const fs = require('fs');
const path = require('path');
const https = require('https');

const LOG_FILE = 'C:/Users/kanna/nvidia-nim-mcp/stdio.log';

// Clean log file at startup
try {
  fs.writeFileSync(LOG_FILE, `=== STARTING MCP SERVER AT ${new Date().toISOString()} ===\n`);
} catch (e) {
  // Ignore
}

function logToFile(msg) {
  try {
    fs.appendFileSync(LOG_FILE, msg + '\n');
  } catch (e) {
    // Ignore
  }
}

// Read input lines
let buffer = '';
process.stdin.on('data', chunk => {
  const str = chunk.toString();
  logToFile(`[IN DATA] ${str}`);
  buffer += str;
  let lineEnd;
  while ((lineEnd = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, lineEnd).trim();
    buffer = buffer.slice(lineEnd + 1);
    if (line) {
      logToFile(`[IN LINE] ${line}`);
      handleLine(line);
    }
  }
});

process.stdin.on('end', () => {
  logToFile('[SYSTEM] Stdin closed, exiting.');
  process.exit(0);
});

function sendResponse(id, result) {
  const response = {
    jsonrpc: '2.0',
    id: id !== undefined && id !== null ? id : null,
    result
  };
  const jsonStr = JSON.stringify(response);
  logToFile(`[OUT RESULT] ${jsonStr}`);
  process.stdout.write(jsonStr + '\n');
}

function sendError(id, code, message, data = null) {
  const response = {
    jsonrpc: '2.0',
    id: id !== undefined && id !== null ? id : null,
    error: {
      code,
      message
    }
  };
  if (data) {
    response.error.data = data;
  }
  const jsonStr = JSON.stringify(response);
  logToFile(`[OUT ERROR] ${jsonStr}`);
  process.stdout.write(jsonStr + '\n');
}

function logError(msg) {
  logToFile(`[STDERR ERROR] ${msg}`);
  process.stderr.write(`[Error] ${msg}\n`);
}

function logInfo(msg) {
  logToFile(`[STDERR INFO] ${msg}`);
  process.stderr.write(`[Info] ${msg}\n`);
}

function handleLine(line) {
  let requestId = null;
  try {
    const request = JSON.parse(line);
    requestId = request.id;
    const { method, params } = request;
    const isNotification = requestId === undefined || requestId === null;
    logInfo(`Received method: ${method} (Notification: ${isNotification})`);
    
    if (method === 'initialize') {
      const clientProtoVersion = params && params.protocolVersion ? params.protocolVersion : '2024-11-05';
      sendResponse(requestId, {
        protocolVersion: clientProtoVersion,
        capabilities: {
          tools: {}
        },
        serverInfo: {
          name: 'nvidia-nim-mcp',
          version: '1.0.0'
        }
      });
    } else if (method === 'notifications/initialized' || method === 'initialized') {
      logInfo('Client initialized successfully (notification received)');
    } else if (method === 'tools/list') {
      const toolDefinitions = [
        {
          name: 'nim_run_file',
          description: 'Send file content to an NVIDIA NIM LLM with an instruction. Writes result directly to an output file to keep token usage low.',
          inputSchema: {
            type: 'object',
            properties: {
              inputFile: { type: 'string', description: 'Absolute path to the input file to read' },
              outputFile: { type: 'string', description: 'Absolute path to the output file to write the result' },
              instruction: { type: 'string', description: 'The instructions or query to process the file' },
              model: { type: 'string', description: 'Model ID. Default is meta/llama-3.3-70b-instruct.' },
              systemPrompt: { type: 'string', description: 'Optional system prompt to guide the model' }
            },
            required: ['inputFile', 'outputFile', 'instruction']
          }
        },
        {
          name: 'nim_chat',
          description: 'Send a standard chat prompt to an NVIDIA NIM LLM.',
          inputSchema: {
            type: 'object',
            properties: {
              prompt: { type: 'string', description: 'Prompt to send to the model' },
              model: { type: 'string', description: 'Model ID. Default is meta/llama-3.3-70b-instruct.' },
              systemPrompt: { type: 'string', description: 'Optional system prompt' }
            },
            required: ['prompt']
          }
        },
        {
          name: 'nim_list_models',
          description: 'Get list of all available models in the NVIDIA NIM catalog.',
          inputSchema: {
            type: 'object',
            properties: {}
          }
        }
      ];
      sendResponse(requestId, {
        tools: toolDefinitions
      });
    } else if (method === 'tools/call') {
      handleToolCall(requestId, params.name, params.arguments);
    } else {
      if (!isNotification) {
        sendError(requestId, -32601, `Method not found: ${method}`);
      }
    }
  } catch (err) {
    logError(`Failed to parse/handle line: ${err.message}`);
    sendError(requestId, -32700, `Parse error: ${err.message}`);
  }
}

function callNvidiaNim(model, systemPrompt, promptContent) {
  return new Promise((resolve, reject) => {
    const apiKey = process.env.NVIDIA_API_KEY;
    if (!apiKey) {
      return reject(new Error('NVIDIA_API_KEY environment variable is not set.'));
    }

    const payload = JSON.stringify({
      model: model || 'meta/llama-3.3-70b-instruct',
      messages: [
        { role: 'system', content: systemPrompt || 'You are a helpful coding assistant.' },
        { role: 'user', content: promptContent }
      ],
      temperature: 0.2,
      max_tokens: 4096
    });

    const options = {
      hostname: 'integrate.api.nvidia.com',
      port: 443,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const parsed = JSON.parse(data);
            const responseText = parsed.choices[0].message.content;
            resolve(responseText);
          } catch (e) {
            reject(new Error(`Failed to parse response: ${e.message}. Raw response: ${data}`));
          }
        } else {
          reject(new Error(`NIM API returned status ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', (e) => {
      reject(e);
    });

    req.write(payload);
    req.end();
  });
}

function handleToolCall(id, name, args) {
  if (name === 'nim_chat') {
    callNvidiaNim(args.model, args.systemPrompt, args.prompt)
      .then(result => {
        sendResponse(id, {
          content: [
            {
              type: 'text',
              text: result
            }
          ]
        });
      })
      .catch(err => {
        sendError(id, -32603, err.message);
      });
  } else if (name === 'nim_run_file') {
    const { inputFile, outputFile, instruction, model, systemPrompt } = args;
    
    // Resolve absolute paths
    const resolvedInput = path.resolve(inputFile);
    const resolvedOutput = path.resolve(outputFile);
    
    fs.readFile(resolvedInput, 'utf8', (err, fileContent) => {
      if (err) {
        return sendError(id, -32602, `Failed to read input file: ${err.message}`);
      }
      
      const fullPrompt = `${instruction}\n\n=== FILE CONTENT ===\n${fileContent}\n=== END FILE CONTENT ===`;
      
      callNvidiaNim(model, systemPrompt, fullPrompt)
        .then(result => {
          // Create directory if not exists
          const dir = path.dirname(resolvedOutput);
          fs.mkdir(dir, { recursive: true }, (mkErr) => {
            if (mkErr) {
              return sendError(id, -32603, `Failed to create output directory: ${mkErr.message}`);
            }
            
            fs.writeFile(resolvedOutput, result, 'utf8', (writeErr) => {
              if (writeErr) {
                return sendError(id, -32603, `Failed to write output file: ${writeErr.message}`);
              }
              
              sendResponse(id, {
                content: [
                  {
                    type: 'text',
                    text: `Successfully processed file. Output written to: ${resolvedOutput}`
                  }
                ]
              });
            });
          });
        })
        .catch(err => {
          sendError(id, -32603, err.message);
        });
    });
  } else if (name === 'nim_list_models') {
    const apiKey = process.env.NVIDIA_API_KEY;
    if (!apiKey) {
      return sendError(id, -32603, 'NVIDIA_API_KEY environment variable is not set.');
    }

    const options = {
      hostname: 'integrate.api.nvidia.com',
      port: 443,
      path: '/v1/models',
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const parsed = JSON.parse(data);
            const ids = parsed.data.map(m => m.id);
            sendResponse(id, {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(ids, null, 2)
                }
              ]
            });
          } catch (e) {
            sendError(id, -32603, `Failed to parse response: ${e.message}`);
          }
        } else {
          sendError(id, -32603, `NIM API returned status ${res.statusCode}`);
        }
      });
    });

    req.on('error', (e) => {
      sendError(id, -32603, e.message);
    });

    req.end();
  } else {
    sendError(id, -32601, `Tool not found: ${name}`);
  }
}
