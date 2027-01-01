// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, eaddress, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @notice Single-lot, non-binding auction. No deposits or asset transfers.
contract ConfidentialAuction is ZamaEthereumConfig {
    enum Phase { Bidding, Revealing, Finished }
    Phase public phase;
    uint256 public immutable deadline;
    uint256 public bidCount;
    mapping(address => bool) public hasBid;
    address public winner;
    eaddress public encryptedWinner;
    euint64 private best;

    error InvalidDeadline();
    error BiddingClosed();
    error AlreadyBid();
    error CannotClose();
    error NotRevealing();

    event BidAccepted(address indexed bidder);
    event RevealRequested(bytes32 handle);
    event Finished(address indexed winner);

    constructor(uint256 endTime) {
        if (endTime <= block.timestamp) revert InvalidDeadline();
        deadline = endTime;
    }

    function bid(externalEuint64 input, bytes calldata proof) external {
        if (block.timestamp >= deadline) revert BiddingClosed();
        if (hasBid[msg.sender]) revert AlreadyBid();
        euint64 amount = FHE.fromExternal(input, proof);
        eaddress bidder = FHE.asEaddress(msg.sender);
        // The first bid wins even if zero. Strict comparison preserves earlier ties.
        if (bidCount == 0) {
            best = amount;
            encryptedWinner = bidder;
        } else {
            ebool higher = FHE.gt(amount, best);
            best = FHE.select(higher, amount, best);
            encryptedWinner = FHE.select(higher, bidder, encryptedWinner);
        }
        FHE.allowThis(best);
        FHE.allowThis(encryptedWinner);
        hasBid[msg.sender] = true;
        ++bidCount;
        emit BidAccepted(msg.sender);
    }

    function close() external {
        if (block.timestamp < deadline || phase != Phase.Bidding) revert CannotClose();
        if (bidCount == 0) {
            phase = Phase.Finished;
            emit Finished(address(0));
            return;
        }
        phase = Phase.Revealing;
        FHE.makePubliclyDecryptable(encryptedWinner);
        emit RevealRequested(eaddress.unwrap(encryptedWinner));
    }

    function finalize(address result, bytes calldata proof) external {
        if (phase != Phase.Revealing) revert NotRevealing();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = eaddress.unwrap(encryptedWinner);
        FHE.checkSignatures(handles, abi.encode(result), proof);
        phase = Phase.Finished;
        winner = result;
        emit Finished(result);
    }
}
