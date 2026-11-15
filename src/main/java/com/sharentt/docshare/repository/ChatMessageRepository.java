package com.sharentt.docshare.repository;

import com.sharentt.docshare.model.ChatMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {
    List<ChatMessage> findTop200ByRoomOrderByIdDesc(String room);
    List<ChatMessage> findTop200ByOrderByIdDesc();
    long countByRoom(String room);
}
