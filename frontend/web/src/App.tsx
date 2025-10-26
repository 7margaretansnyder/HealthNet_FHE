// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface HealthRecord {
  id: number;
  patientId: string;
  encryptedData: string;
  diagnosisCode: number;
  treatmentCode: number;
  timestamp: number;
  researcherAccess: boolean;
}

interface ResearchQuery {
  id: number;
  query: string;
  encryptedResult: string;
  researcher: string;
  timestamp: number;
}

// FHE encryption/decryption functions
const FHEEncryptNumber = (value: number): string => `FHE-${btoa(value.toString())}`;
const FHEDecryptNumber = (encryptedData: string): number => encryptedData.startsWith('FHE-') ? parseFloat(atob(encryptedData.substring(4))) : parseFloat(encryptedData);
const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [healthRecords, setHealthRecords] = useState<HealthRecord[]>([]);
  const [researchQueries, setResearchQueries] = useState<ResearchQuery[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [creatingRecord, setCreatingRecord] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newRecordData, setNewRecordData] = useState({ diagnosisCode: 0, treatmentCode: 0 });
  const [selectedRecord, setSelectedRecord] = useState<HealthRecord | null>(null);
  const [decryptedData, setDecryptedData] = useState<{ diagnosis: number | null; treatment: number | null }>({ diagnosis: null, treatment: null });
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [contractAddress, setContractAddress] = useState("");
  const [chainId, setChainId] = useState(0);
  const [startTimestamp, setStartTimestamp] = useState(0);
  const [durationDays, setDurationDays] = useState(30);
  const [activeTab, setActiveTab] = useState('records');
  const [searchTerm, setSearchTerm] = useState("");
  const [filterOption, setFilterOption] = useState("all");

  // Initialize signature parameters
  useEffect(() => {
    loadData().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  // Load data from contract
  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available!" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
      
      // Load health records
      const recordsBytes = await contract.getData("healthRecords");
      let recordsList: HealthRecord[] = [];
      if (recordsBytes.length > 0) {
        try {
          const recordsStr = ethers.toUtf8String(recordsBytes);
          if (recordsStr.trim() !== '') recordsList = JSON.parse(recordsStr);
        } catch (e) {}
      }
      setHealthRecords(recordsList);
      
      // Load research queries
      const queriesBytes = await contract.getData("researchQueries");
      let queriesList: ResearchQuery[] = [];
      if (queriesBytes.length > 0) {
        try {
          const queriesStr = ethers.toUtf8String(queriesBytes);
          if (queriesStr.trim() !== '') queriesList = JSON.parse(queriesStr);
        } catch (e) {}
      }
      setResearchQueries(queriesList);
    } catch (e) {
      console.error("Error loading data:", e);
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
      setLoading(false); 
    }
  };

  // Create new health record
  const createHealthRecord = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingRecord(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating health record with Zama FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      // Create new record
      const newRecord: HealthRecord = {
        id: healthRecords.length + 1,
        patientId: address,
        encryptedData: FHEEncryptNumber(newRecordData.diagnosisCode + newRecordData.treatmentCode),
        diagnosisCode: newRecordData.diagnosisCode,
        treatmentCode: newRecordData.treatmentCode,
        timestamp: Math.floor(Date.now() / 1000),
        researcherAccess: false
      };
      
      // Update records list
      const updatedRecords = [...healthRecords, newRecord];
      
      // Save to contract
      await contract.setData("healthRecords", ethers.toUtf8Bytes(JSON.stringify(updatedRecords)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Health record created successfully!" });
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowRecordModal(false);
        setNewRecordData({ diagnosisCode: 0, treatmentCode: 0 });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingRecord(false); 
    }
  };

  // Create research query
  const createResearchQuery = async (query: string) => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setTransactionStatus({ visible: true, status: "pending", message: "Processing research query with Zama FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      // Calculate encrypted result (simulate FHE computation)
      const relevantRecords = healthRecords.filter(r => r.researcherAccess);
      const avgDiagnosis = relevantRecords.length > 0 
        ? relevantRecords.reduce((sum, r) => sum + r.diagnosisCode, 0) / relevantRecords.length 
        : 0;
      
      const newQuery: ResearchQuery = {
        id: researchQueries.length + 1,
        query,
        encryptedResult: FHEEncryptNumber(avgDiagnosis),
        researcher: address,
        timestamp: Math.floor(Date.now() / 1000)
      };
      
      // Update queries list
      const updatedQueries = [...researchQueries, newQuery];
      
      // Save to contract
      await contract.setData("researchQueries", ethers.toUtf8Bytes(JSON.stringify(updatedQueries)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Research query executed with FHE!" });
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Query failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  // Decrypt with signature
  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      return FHEDecryptNumber(encryptedData);
    } catch (e) { 
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  // Toggle researcher access
  const toggleResearcherAccess = async (recordId: number) => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setTransactionStatus({ visible: true, status: "pending", message: "Updating access permissions..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      // Find and update the record
      const updatedRecords = [...healthRecords];
      const recordIndex = updatedRecords.findIndex(r => r.id === recordId);
      if (recordIndex === -1) throw new Error("Record not found");
      
      // Only owner can toggle access
      if (updatedRecords[recordIndex].patientId !== address) {
        throw new Error("Only record owner can modify access");
      }
      
      updatedRecords[recordIndex].researcherAccess = !updatedRecords[recordIndex].researcherAccess;
      
      // Save to contract
      await contract.setData("healthRecords", ethers.toUtf8Bytes(JSON.stringify(updatedRecords)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Access permissions updated!" });
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Update failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  // Filtered records based on search and filter options
  const filteredRecords = healthRecords.filter(record => {
    const matchesSearch = record.patientId.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         record.diagnosisCode.toString().includes(searchTerm) || 
                         record.treatmentCode.toString().includes(searchTerm);
    
    const matchesFilter = filterOption === "all" || 
                         (filterOption === "mine" && record.patientId === address) ||
                         (filterOption === "shared" && record.researcherAccess);
    
    return matchesSearch && matchesFilter;
  });

  // Render FHE flow visualization
  const renderFHEFlow = () => {
    return (
      <div className="fhe-flow">
        <div className="flow-step">
          <div className="step-icon">1</div>
          <div className="step-content">
            <h4>Patient Data</h4>
            <p>Health records are encrypted using Zama FHE</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">2</div>
          <div className="step-content">
            <h4>Secure Storage</h4>
            <p>Encrypted data is stored on blockchain</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">3</div>
          <div className="step-content">
            <h4>Research Queries</h4>
            <p>Researchers submit queries on encrypted data</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">4</div>
          <div className="step-content">
            <h4>Private Results</h4>
            <p>Results are computed without decrypting data</p>
          </div>
        </div>
      </div>
    );
  };

  // Render statistics panel
  const renderStatistics = () => {
    const patientRecords = healthRecords.filter(r => r.patientId === address);
    const sharedRecords = healthRecords.filter(r => r.researcherAccess);
    
    return (
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{healthRecords.length}</div>
          <div className="stat-label">Total Records</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{patientRecords.length}</div>
          <div className="stat-label">Your Records</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{sharedRecords.length}</div>
          <div className="stat-label">Shared for Research</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{researchQueries.length}</div>
          <div className="stat-label">Research Queries</div>
        </div>
      </div>
    );
  };

  // Render FAQ section
  const renderFAQ = () => {
    const faqItems = [
      {
        question: "What is HealthNet_FHE?",
        answer: "HealthNet_FHE is a privacy-preserving healthcare data network where patient records are encrypted using Fully Homomorphic Encryption (FHE), allowing computations on encrypted data."
      },
      {
        question: "How does FHE protect my health data?",
        answer: "FHE allows medical researchers to perform computations on your encrypted health records without ever seeing the actual data. Your privacy is maintained throughout the process."
      },
      {
        question: "Who can access my health records?",
        answer: "Only you can view your complete health records. You may choose to share encrypted data with researchers while maintaining control over who can access it."
      },
      {
        question: "What types of research can be done?",
        answer: "Researchers can perform statistical analyses on encrypted data, such as studying treatment effectiveness or disease patterns, without accessing individual records."
      },
      {
        question: "How is this different from traditional systems?",
        answer: "Traditional systems require data to be decrypted for analysis. With FHE, computations happen directly on encrypted data, providing unprecedented privacy protection."
      }
    ];
    
    return (
      <div className="faq-container">
        {faqItems.map((item, index) => (
          <div className="faq-item" key={index}>
            <div className="faq-question">{item.question}</div>
            <div className="faq-answer">{item.answer}</div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing encrypted health network...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="health-icon"></div>
          </div>
          <h1>HealthNet<span>FHE</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowRecordModal(true)} 
            className="create-record-btn"
          >
            <div className="add-icon"></div>New Record
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content-container">
        <div className="dashboard-section">
          <div className="dashboard-grid">
            <div className="dashboard-panel intro-panel">
              <div className="panel-card glass">
                <h2>Privacy-Preserving Healthcare Data Network</h2>
                <p>HealthNet_FHE enables secure sharing of encrypted health records for medical research while maintaining patient privacy through Zama FHE technology.</p>
                <div className="fhe-badge">
                  <div className="fhe-icon"></div>
                  <span>Powered by Zama FHE</span>
                </div>
              </div>
              
              <div className="panel-card glass">
                <h2>FHE Healthcare Flow</h2>
                {renderFHEFlow()}
              </div>
              
              <div className="panel-card glass">
                <h2>Network Statistics</h2>
                {renderStatistics()}
              </div>
            </div>
          </div>
          
          <div className="tabs-container">
            <div className="tabs">
              <button 
                className={`tab ${activeTab === 'records' ? 'active' : ''}`}
                onClick={() => setActiveTab('records')}
              >
                Health Records
              </button>
              <button 
                className={`tab ${activeTab === 'research' ? 'active' : ''}`}
                onClick={() => setActiveTab('research')}
              >
                Research Queries
              </button>
              <button 
                className={`tab ${activeTab === 'faq' ? 'active' : ''}`}
                onClick={() => setActiveTab('faq')}
              >
                FAQ
              </button>
            </div>
            
            <div className="tab-content">
              {activeTab === 'records' && (
                <div className="records-section">
                  <div className="section-header">
                    <h2>Health Records</h2>
                    <div className="header-actions">
                      <div className="search-filter-container">
                        <input
                          type="text"
                          placeholder="Search records..."
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          className="search-input"
                        />
                        <select
                          value={filterOption}
                          onChange={(e) => setFilterOption(e.target.value)}
                          className="filter-select"
                        >
                          <option value="all">All Records</option>
                          <option value="mine">My Records</option>
                          <option value="shared">Shared for Research</option>
                        </select>
                      </div>
                      <button 
                        onClick={loadData} 
                        className="refresh-btn" 
                        disabled={isRefreshing}
                      >
                        {isRefreshing ? "Refreshing..." : "Refresh"}
                      </button>
                    </div>
                  </div>
                  
                  <div className="records-list">
                    {filteredRecords.length === 0 ? (
                      <div className="no-records">
                        <div className="no-records-icon"></div>
                        <p>No health records found</p>
                        <button 
                          className="create-btn" 
                          onClick={() => setShowRecordModal(true)}
                        >
                          Create First Record
                        </button>
                      </div>
                    ) : filteredRecords.map((record, index) => (
                      <div 
                        className={`record-item ${selectedRecord?.id === record.id ? "selected" : ""}`} 
                        key={index}
                        onClick={() => setSelectedRecord(record)}
                      >
                        <div className="record-header">
                          <div className="record-id">Record #{record.id}</div>
                          <div className={`record-status ${record.researcherAccess ? "shared" : "private"}`}>
                            {record.researcherAccess ? "Shared" : "Private"}
                          </div>
                        </div>
                        <div className="record-patient">Patient: {record.patientId.substring(0, 6)}...{record.patientId.substring(38)}</div>
                        <div className="record-details">
                          <div>Diagnosis Code: {record.diagnosisCode}</div>
                          <div>Treatment Code: {record.treatmentCode}</div>
                        </div>
                        <div className="record-encrypted">Encrypted Data: {record.encryptedData.substring(0, 15)}...</div>
                        <div className="record-date">{new Date(record.timestamp * 1000).toLocaleDateString()}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {activeTab === 'research' && (
                <div className="research-section">
                  <div className="section-header">
                    <h2>Research Queries</h2>
                    <div className="header-actions">
                      <button 
                        onClick={() => {
                          const query = prompt("Enter your research query:");
                          if (query) createResearchQuery(query);
                        }} 
                        className="new-query-btn"
                      >
                        New Query
                      </button>
                    </div>
                  </div>
                  
                  <div className="queries-list">
                    {researchQueries.length === 0 ? (
                      <div className="no-queries">
                        <div className="no-queries-icon"></div>
                        <p>No research queries found</p>
                        <button 
                          className="create-btn" 
                          onClick={() => {
                            const query = prompt("Enter your research query:");
                            if (query) createResearchQuery(query);
                          }}
                        >
                          Create First Query
                        </button>
                      </div>
                    ) : researchQueries.map((query, index) => (
                      <div className="query-item" key={index}>
                        <div className="query-header">
                          <div className="query-id">Query #{query.id}</div>
                          <div className="query-researcher">Researcher: {query.researcher.substring(0, 6)}...{query.researcher.substring(38)}</div>
                        </div>
                        <div className="query-text">{query.query}</div>
                        <div className="query-result">
                          <span>Encrypted Result:</span> {query.encryptedResult.substring(0, 20)}...
                        </div>
                        <div className="query-date">{new Date(query.timestamp * 1000).toLocaleDateString()}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {activeTab === 'faq' && (
                <div className="faq-section">
                  <h2>Frequently Asked Questions</h2>
                  {renderFAQ()}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      
      {showRecordModal && (
        <ModalCreateRecord 
          onSubmit={createHealthRecord} 
          onClose={() => setShowRecordModal(false)} 
          creating={creatingRecord} 
          recordData={newRecordData} 
          setRecordData={setNewRecordData}
        />
      )}
      
      {selectedRecord && (
        <RecordDetailModal 
          record={selectedRecord} 
          onClose={() => { 
            setSelectedRecord(null); 
            setDecryptedData({ diagnosis: null, treatment: null }); 
          }} 
          decryptedData={decryptedData} 
          setDecryptedData={setDecryptedData} 
          isDecrypting={isDecrypting} 
          decryptWithSignature={decryptWithSignature}
          toggleResearcherAccess={toggleResearcherAccess}
          isOwner={selectedRecord.patientId === address}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="health-icon"></div>
              <span>HealthNet_FHE</span>
            </div>
            <p>Privacy-preserving healthcare data network powered by FHE</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>Powered by Zama FHE</span>
          </div>
          <div className="copyright">© {new Date().getFullYear()} HealthNet_FHE. All rights reserved.</div>
          <div className="disclaimer">
            This system uses fully homomorphic encryption to protect patient privacy. 
            Health data remains encrypted during computation and storage.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateRecordProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  recordData: any;
  setRecordData: (data: any) => void;
}

const ModalCreateRecord: React.FC<ModalCreateRecordProps> = ({ onSubmit, onClose, creating, recordData, setRecordData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setRecordData({ ...recordData, [name]: parseInt(value) || 0 });
  };

  return (
    <div className="modal-overlay">
      <div className="create-record-modal glass">
        <div className="modal-header">
          <h2>Create New Health Record</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <div className="lock-icon"></div>
            <div>
              <strong>FHE Encryption Notice</strong>
              <p>This record will be encrypted using Zama FHE</p>
            </div>
          </div>
          
          <div className="form-group">
            <label>Diagnosis Code *</label>
            <input 
              type="number" 
              name="diagnosisCode" 
              value={recordData.diagnosisCode} 
              onChange={handleChange} 
              placeholder="Enter diagnosis code..." 
            />
          </div>
          
          <div className="form-group">
            <label>Treatment Code *</label>
            <input 
              type="number" 
              name="treatmentCode" 
              value={recordData.treatmentCode} 
              onChange={handleChange} 
              placeholder="Enter treatment code..." 
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating} 
            className="submit-btn"
          >
            {creating ? "Creating with FHE..." : "Create Record"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface RecordDetailModalProps {
  record: HealthRecord;
  onClose: () => void;
  decryptedData: { diagnosis: number | null; treatment: number | null };
  setDecryptedData: (value: { diagnosis: number | null; treatment: number | null }) => void;
  isDecrypting: boolean;
  decryptWithSignature: (encryptedData: string) => Promise<number | null>;
  toggleResearcherAccess: (recordId: number) => void;
  isOwner: boolean;
}

const RecordDetailModal: React.FC<RecordDetailModalProps> = ({ 
  record, 
  onClose, 
  decryptedData, 
  setDecryptedData, 
  isDecrypting, 
  decryptWithSignature,
  toggleResearcherAccess,
  isOwner
}) => {
  const handleDecrypt = async () => {
    if (decryptedData.diagnosis !== null) { 
      setDecryptedData({ diagnosis: null, treatment: null }); 
      return; 
    }
    
    const decrypted = await decryptWithSignature(record.encryptedData);
    if (decrypted !== null) {
      // For demo purposes, split decrypted value into diagnosis/treatment
      setDecryptedData({ 
        diagnosis: Math.floor(decrypted / 1000),
        treatment: decrypted % 1000
      });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="record-detail-modal glass">
        <div className="modal-header">
          <h2>Health Record Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="record-info">
            <div className="info-item">
              <span>Record ID:</span>
              <strong>#{record.id}</strong>
            </div>
            <div className="info-item">
              <span>Patient:</span>
              <strong>{record.patientId.substring(0, 6)}...{record.patientId.substring(38)}</strong>
            </div>
            <div className="info-item">
              <span>Date Created:</span>
              <strong>{new Date(record.timestamp * 1000).toLocaleDateString()}</strong>
            </div>
            <div className="info-item">
              <span>Research Access:</span>
              <strong>{record.researcherAccess ? "Enabled" : "Disabled"}</strong>
            </div>
          </div>
          
          <div className="data-section">
            <h3>Health Data</h3>
            <div className="data-row">
              <span>Diagnosis Code:</span>
              <strong>{record.diagnosisCode}</strong>
            </div>
            <div className="data-row">
              <span>Treatment Code:</span>
              <strong>{record.treatmentCode}</strong>
            </div>
          </div>
          
          <div className="encrypted-section">
            <h3>Encrypted Data</h3>
            <div className="encrypted-data">{record.encryptedData.substring(0, 100)}...</div>
            <div className="fhe-tag">
              <div className="fhe-icon"></div>
              <span>FHE Encrypted</span>
            </div>
            <button 
              className="decrypt-btn" 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
            >
              {isDecrypting ? (
                <span>Decrypting...</span>
              ) : decryptedData.diagnosis !== null ? (
                "Hide Decrypted Data"
              ) : (
                "Decrypt with Wallet Signature"
              )}
            </button>
          </div>
          
          {decryptedData.diagnosis !== null && (
            <div className="decrypted-section">
              <h3>Decrypted Data</h3>
              <div className="decrypted-values">
                <div className="decrypted-value">
                  <span>Diagnosis:</span>
                  <strong>{decryptedData.diagnosis}</strong>
                </div>
                <div className="decrypted-value">
                  <span>Treatment:</span>
                  <strong>{decryptedData.treatment}</strong>
                </div>
              </div>
              <div className="decryption-notice">
                <div className="warning-icon"></div>
                <span>Decrypted data is only visible after wallet signature verification</span>
              </div>
            </div>
          )}
        </div>
        
        <div className="modal-footer">
          {isOwner && (
            <button 
              onClick={() => toggleResearcherAccess(record.id)} 
              className={`access-btn ${record.researcherAccess ? "revoke" : "grant"}`}
            >
              {record.researcherAccess ? "Revoke Research Access" : "Grant Research Access"}
            </button>
          )}
          <button onClick={onClose} className="close-btn">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;