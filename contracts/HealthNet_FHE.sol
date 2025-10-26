pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract HealthNetFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    address public owner;
    mapping(address => bool) public isProvider;
    bool public paused;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;

    struct Batch {
        uint256 id;
        uint256 creationTimestamp;
        bool closed;
    }
    uint256 public currentBatchId;
    mapping(uint256 => Batch) public batches;

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event PauseToggled(bool paused);
    event CooldownSecondsUpdated(uint256 oldCooldownSeconds, uint256 newCooldownSeconds);
    event BatchOpened(uint256 indexed batchId, uint256 timestamp);
    event BatchClosed(uint256 indexed batchId, uint256 timestamp);
    event DataSubmitted(address indexed provider, uint256 indexed batchId, uint256 encryptedValue);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId, bytes32 stateHash);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256 result);

    error NotOwner();
    error NotProvider();
    error Paused();
    error CooldownActive();
    error BatchClosedOrDoesNotExist();
    error InvalidBatchId();
    error ReplayAttempt();
    error StateMismatch();
    error InvalidProof();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    modifier submissionCooldown(address submitter) {
        if (block.timestamp < lastSubmissionTime[submitter] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    modifier decryptionRequestCooldown(address requester) {
        if (block.timestamp < lastDecryptionRequestTime[requester] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        isProvider[owner] = true;
        currentBatchId = 1;
        _openBatch(currentBatchId);
        cooldownSeconds = 60; // Default cooldown: 60 seconds
        emit ProviderAdded(owner);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        if (!isProvider[provider]) {
            isProvider[provider] = true;
            emit ProviderAdded(provider);
        }
    }

    function removeProvider(address provider) external onlyOwner {
        if (isProvider[provider]) {
            isProvider[provider] = false;
            emit ProviderRemoved(provider);
        }
    }

    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
        emit PauseToggled(_paused);
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        uint256 oldCooldownSeconds = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSecondsUpdated(oldCooldownSeconds, newCooldownSeconds);
    }

    function openBatch() external onlyOwner whenNotPaused {
        currentBatchId++;
        _openBatch(currentBatchId);
    }

    function closeBatch(uint256 batchId) external onlyOwner {
        if (batchId == 0 || batchId > currentBatchId) revert InvalidBatchId();
        Batch storage batch = batches[batchId];
        if (batch.closed) revert BatchClosedOrDoesNotExist();
        batch.closed = true;
        emit BatchClosed(batchId, block.timestamp);
    }

    function submitEncryptedData(euint32 encryptedValue) external onlyProvider whenNotPaused submissionCooldown(msg.sender) {
        if (batches[currentBatchId].closed) revert BatchClosedOrDoesNotExist();

        lastSubmissionTime[msg.sender] = block.timestamp;
        // In a real scenario, encryptedValue would be stored in a mapping associated with the batch and provider
        // For this example, we just emit it.
        emit DataSubmitted(msg.sender, currentBatchId, encryptedValue.toBytes32());
    }

    function requestDrugEffectiveness(uint256 batchId) external whenNotPaused decryptionRequestCooldown(msg.sender) {
        if (batchId == 0 || batchId > currentBatchId) revert InvalidBatchId();
        Batch storage batch = batches[batchId];
        if (!batch.closed) revert BatchClosedOrDoesNotExist(); // Must be closed for analysis

        // Placeholder: In a real scenario, this would fetch encrypted data for the batch
        // For this example, we'll use a dummy encrypted value.
        euint32 dummyEncryptedValue = FHE.asEuint32(42); // Example: 42 represents some encrypted data
        _initIfNeeded(dummyEncryptedValue);

        // 1. Prepare Ciphertexts
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = dummyEncryptedValue.toBytes32();

        // 2. Compute State Hash
        bytes32 stateHash = _hashCiphertexts(cts);

        // 3. Request Decryption
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);

        // 4. Store Context
        decryptionContexts[requestId] = DecryptionContext({ batchId: batchId, stateHash: stateHash, processed: false });
        lastDecryptionRequestTime[msg.sender] = block.timestamp;

        emit DecryptionRequested(requestId, batchId, stateHash);
    }

    function myCallback(uint256 requestId, bytes memory cleartexts, bytes memory proof) public {
        // a. Replay Guard
        if (decryptionContexts[requestId].processed) revert ReplayAttempt();

        // b. State Verification
        // Rebuild cts in the exact same order as in requestDrugEffectiveness
        // This example assumes one ciphertext was submitted for decryption
        bytes32[] memory cts = new bytes32[](1);
        // In a real scenario, you would reconstruct the ciphertexts from storage
        // For this example, we use the dummy value again, assuming it's what was sent
        euint32 dummyEncryptedValue = FHE.asEuint32(42); // Must match what was used in requestDrugEffectiveness
        _initIfNeeded(dummyEncryptedValue);
        cts[0] = dummyEncryptedValue.toBytes32();

        bytes32 currentHash = _hashCiphertexts(cts);
        if (currentHash != decryptionContexts[requestId].stateHash) {
            revert StateMismatch();
        }

        // c. Proof Verification
        if (!FHE.checkSignatures(requestId, cleartexts, proof)) {
            revert InvalidProof();
        }

        // d. Decode & Finalize
        // Decode cleartexts in the same order
        uint256 result = abi.decode(cleartexts, (uint256));
        decryptionContexts[requestId].processed = true;

        emit DecryptionCompleted(requestId, decryptionContexts[requestId].batchId, result);
        // Further logic with the decrypted result would go here
    }

    function _openBatch(uint256 batchId) private {
        batches[batchId] = Batch({ id: batchId, creationTimestamp: block.timestamp, closed: false });
        emit BatchOpened(batchId, block.timestamp);
    }

    function _hashCiphertexts(bytes32[] memory cts) private view returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 v) private view {
        if (!FHE.isInitialized(v)) {
            revert("FHE library not initialized. Call FHE.init() first.");
        }
    }

    function _requireInitialized(euint32 v) private view {
        if (!FHE.isInitialized(v)) {
            revert("FHE library not initialized. Call FHE.init() first.");
        }
    }
}