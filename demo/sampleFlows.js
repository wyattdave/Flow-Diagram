// Rich realistic Power Automate definition.json samples & plain Mermaid examples for the product page demo

const oSharePointApprovalFlow = {
  properties: {
    displayName: 'SharePoint Expense Approval & Custom ERP Sync',
    description: 'Triggers when a new SharePoint expense item is created, loops through line items, routes through conditional approval, handles errors with Scope, and posts to a custom ERP connector.',
    connectionReferences: {
      shared_sharepointonline: {
        api: { name: 'shared_sharepointonline' },
        displayName: 'SharePoint Online'
      },
      shared_office365: {
        api: { name: 'shared_office365' },
        displayName: 'Office 365 Outlook'
      },
      shared_teams: {
        api: { name: 'shared_teams' },
        displayName: 'Microsoft Teams'
      },
      shared_excelonlinebusiness: {
        api: { name: 'shared_excelonlinebusiness' },
        displayName: 'Excel Online (Business)'
      },
      shared_autoreview: {
        api: { name: 'shared_autoreview' },
        displayName: 'AutoReview ERP Custom Connector'
      }
    },
    definition: {
      $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
      contentVersion: '1.0.0.0',
      parameters: {},
      triggers: {
        When_an_item_is_created: {
          type: 'OpenApiConnection',
          recurrence: { frequency: 'Minute', interval: 2 },
          inputs: {
            host: {
              apiId: '/providers/Microsoft.PowerApps/apis/shared_sharepointonline',
              connectionName: 'shared_sharepointonline',
              operationId: 'GetOnNewItems'
            },
            parameters: {
              dataset: 'https://contoso.sharepoint.com/sites/Finance',
              table: '742435b6-7897-4636-ab8e-ec347405b9a6'
            }
          }
        }
      },
      actions: {
        Initialize_Approval_Flag: {
          type: 'InitializeVariable',
          runAfter: {},
          inputs: {
            variables: [
              { name: 'bApproved', type: 'boolean', value: false }
            ]
          }
        },
        Get_Expense_Line_Items: {
          type: 'OpenApiConnection',
          runAfter: { Initialize_Approval_Flag: ['Succeeded'] },
          runtimeConfiguration: { paginationPolicy: { minimumItemCount: 1000 } },
          inputs: {
            host: {
              apiId: '/providers/Microsoft.PowerApps/apis/shared_sharepointonline',
              connectionName: 'shared_sharepointonline',
              operationId: 'GetItems'
            },
            parameters: {
              dataset: "@parameters('FinanceSiteUrl')",
              table: "@parameters('ExpenseLinesListId')",
              '$filter': "ParentId eq @{triggerOutputs()?['body/ID']}"
            }
          }
        },
        Try_Process_Expense: {
          type: 'Scope',
          runAfter: { Get_Expense_Line_Items: ['Succeeded'] },
          actions: {
            Apply_to_each_Line_Item: {
              type: 'Foreach',
              foreach: "@outputs('Get_Expense_Line_Items')?['body/value']",
              runAfter: {},
              actions: {
                Check_Amount_Threshold: {
                  type: 'If',
                  expression: {
                    greater: ["@items('Apply_to_each_Line_Item')?['Amount']", 500]
                  },
                  runAfter: {},
                  actions: {
                    Post_Executive_Teams_Alert: {
                      type: 'OpenApiConnection',
                      runAfter: {},
                      inputs: {
                        host: {
                          apiId: '/providers/Microsoft.PowerApps/apis/shared_teams',
                          connectionName: 'shared_teams',
                          operationId: 'PostMessageToConversation'
                        },
                        parameters: {
                          poster: 'Flow bot',
                          location: 'Channel',
                          body: {
                            recipient: { groupId: 'finance-exec-team', channelId: 'approvals' },
                            messageBody: "High-value expense @{items('Apply_to_each_Line_Item')?['Title']} requires review."
                          }
                        }
                      }
                    },
                    Set_Approval_False: {
                      type: 'SetVariable',
                      runAfter: { Post_Executive_Teams_Alert: ['Succeeded'] },
                      inputs: { name: 'bApproved', value: false }
                    }
                  },
                  else: {
                    actions: {
                      Sync_to_Custom_AutoReview_ERP: {
                        type: 'OpenApiConnection',
                        description: 'Calls our internal custom connector to post auto-approved expenses.',
                        runAfter: {},
                        inputs: {
                          host: {
                            apiId: '/providers/Microsoft.PowerApps/apis/shared_autoreview',
                            connectionName: 'shared_autoreview',
                            operationId: 'SubmitExpenseEntry'
                          },
                          parameters: {
                            expenseId: "@items('Apply_to_each_Line_Item')?['ID']",
                            amount: "@items('Apply_to_each_Line_Item')?['Amount']",
                            costCenter: 'CC-4012'
                          }
                        }
                      },
                      Set_Approval_True: {
                        type: 'SetVariable',
                        runAfter: { Sync_to_Custom_AutoReview_ERP: ['Succeeded'] },
                        inputs: { name: 'bApproved', value: true }
                      }
                    }
                  }
                }
              }
            },
            Run_Excel_Summary_Script: {
              type: 'OpenApiConnection',
              runAfter: { Apply_to_each_Line_Item: ['Succeeded'] },
              inputs: {
                host: {
                  apiId: '/providers/Microsoft.PowerApps/apis/shared_excelonlinebusiness',
                  connectionName: 'shared_excelonlinebusiness',
                  operationId: 'RunScriptProdV2'
                },
                parameters: {
                  source: 'groups/633781e7-c991-4d9d-898c-2f4c466eb51c',
                  file: 'MonthlyExpenses.xlsx',
                  scriptId: 'RefreshSummaryPivot'
                }
              }
            }
          }
        },
        Send_Confirmation_Email: {
          type: 'OpenApiConnection',
          runAfter: { Try_Process_Expense: ['Succeeded'] },
          inputs: {
            host: {
              apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
              connectionName: 'shared_office365',
              operationId: 'SendEmailV2'
            },
            parameters: {
              'emailMessage/To': "@triggerOutputs()?['body/Author/Email']",
              'emailMessage/Subject': "Expense Processed: @{triggerOutputs()?['body/Title']}",
              'emailMessage/Body': 'Your expense request has been processed. Approved: @{variables(\'bApproved\')}.'
            }
          }
        },
        Catch_Send_Failure_Notification: {
          type: 'OpenApiConnection',
          description: 'Runs only when Try_Process_Expense fails or times out.',
          runAfter: { Try_Process_Expense: ['Failed', 'TimedOut'] },
          inputs: {
            host: {
              apiId: '/providers/Microsoft.PowerApps/apis/shared_teams',
              connectionName: 'shared_teams',
              operationId: 'PostMessageToConversation'
            },
            parameters: {
              poster: 'Flow bot',
              location: 'Channel',
              messageBody: 'Expense workflow failed for item @{triggerOutputs()?[\'body/ID\']}.'
            }
          }
        }
      }
    }
  }
};

const oAgentTriageSwitchFlow = {
  properties: {
    displayName: 'Copilot Agent Ticket Triage (Switch & Parallel)',
    description: 'An Agent Builder flow invoked from Copilot Studio that parses JSON, routes priority with Switch, and responds back to the agent.',
    connectionReferences: {
      shared_commondataserviceforapps: {
        api: { name: 'shared_commondataserviceforapps' },
        displayName: 'Microsoft Dataverse'
      },
      shared_office365: {
        api: { name: 'shared_office365' },
        displayName: 'Office 365 Outlook'
      }
    },
    definition: {
      $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
      contentVersion: '1.0.0.0',
      parameters: {},
      triggers: {
        When_an_Agent_calls_the_flow: {
          type: 'Request',
          kind: 'Skills',
          inputs: {
            schema: {
              type: 'object',
              properties: {
                ticketTitle: { type: 'string' },
                priority: { type: 'string' }
              }
            }
          }
        }
      },
      actions: {
        Parse_Agent_Payload: {
          type: 'ParseJson',
          runAfter: {},
          inputs: {
            content: "@triggerBody()",
            schema: { type: 'object' }
          }
        },
        Route_by_Priority: {
          type: 'Switch',
          expression: "@body('Parse_Agent_Payload')?['priority']",
          runAfter: { Parse_Agent_Payload: ['Succeeded'] },
          cases: {
            Critical_Case: {
              case: 'Critical',
              actions: {
                Create_Urgent_Dataverse_Row: {
                  type: 'OpenApiConnection',
                  runAfter: {},
                  inputs: {
                    host: {
                      apiId: '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps',
                      connectionName: 'shared_commondataserviceforapps',
                      operationId: 'CreateRecord'
                    },
                    parameters: {
                      entityName: 'incidents',
                      'item/title': "@body('Parse_Agent_Payload')?['ticketTitle']",
                      'item/prioritycode': 1
                    }
                  }
                }
              }
            },
            Standard_Case: {
              case: 'Standard',
              actions: {
                Send_Support_Queue_Email: {
                  type: 'OpenApiConnection',
                  runAfter: {},
                  inputs: {
                    host: {
                      apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
                      connectionName: 'shared_office365',
                      operationId: 'SendEmailV2'
                    },
                    parameters: {
                      'emailMessage/To': 'support-queue@contoso.com',
                      'emailMessage/Subject': "@body('Parse_Agent_Payload')?['ticketTitle']"
                    }
                  }
                }
              }
            }
          },
          default: {
            actions: {
              Compose_Default_Summary: {
                type: 'Compose',
                runAfter: {},
                inputs: "Logged unassigned ticket: @{body('Parse_Agent_Payload')?['ticketTitle']}"
              }
            }
          }
        },
        Respond_to_Copilot_Agent: {
          type: 'Response',
          kind: 'Skills',
          runAfter: { Route_by_Priority: ['Succeeded'] },
          inputs: {
            statusCode: 200,
            body: {
              status: 'Routed',
              priority: "@body('Parse_Agent_Payload')?['priority']"
            }
          }
        }
      }
    }
  }
};

const oScheduledHttpSyncFlow = {
  properties: {
    displayName: 'Nightly API Sync & Dataverse Upsert',
    description: 'Scheduled recurrence trigger calling an HTTP endpoint, filtering results, and updating Dataverse.',
    definition: {
      $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
      contentVersion: '1.0.0.0',
      triggers: {
        Recurrence_Every_Night: {
          type: 'Recurrence',
          recurrence: { frequency: 'Day', interval: 1, timeZone: 'UTC' }
        }
      },
      actions: {
        Call_Inventory_HTTP_API: {
          type: 'Http',
          runAfter: {},
          inputs: {
            method: 'GET',
            uri: 'https://api.contoso.internal/v2/inventory?changedSince=24h',
            headers: { Accept: 'application/json' }
          }
        },
        Filter_Active_Items: {
          type: 'Query',
          runAfter: { Call_Inventory_HTTP_API: ['Succeeded'] },
          inputs: {
            from: "@body('Call_Inventory_HTTP_API')?['items']",
            where: "@equals(item()?['active'], true)"
          }
        },
        Terminate_if_Empty: {
          type: 'Terminate',
          runAfter: { Filter_Active_Items: ['Failed'] },
          inputs: {
            runStatus: 'Failed',
            runError: { code: '500', message: 'Inventory filter failed' }
          }
        }
      }
    }
  }
};

const sPlainMermaidSample = `flowchart TD
    Start(["When an item is created in SharePoint"])
    GetItems["Get items from SharePoint"]
    CheckAmount{"Condition: Amount > 1000"}
    NotifyTeams["Post message to Teams"]
    SendMail["Send Outlook email"]
    Done(("Terminate flow"))

    Start --> GetItems
    GetItems --> CheckAmount
    CheckAmount -->|Yes| NotifyTeams
    CheckAmount -->|No| SendMail
    NotifyTeams --> Done
    SendMail --> Done`;

export {
  oSharePointApprovalFlow,
  oAgentTriageSwitchFlow,
  oScheduledHttpSyncFlow,
  sPlainMermaidSample
};
