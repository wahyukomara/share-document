package com.sharentt.docshare.repository;

import com.sharentt.docshare.model.FileUploadMeta;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Repository
public interface FileUploadMetaRepository extends JpaRepository<FileUploadMeta, Long> {
    List<FileUploadMeta> findByRelativePathOrderByCreatedAtDesc(String relativePath);
    List<FileUploadMeta> findByFullPathStartingWithOrderByCreatedAtDesc(String fullPathPrefix);

    @Transactional
    @Modifying
    @Query("DELETE FROM FileUploadMeta m WHERE m.fullPath = :fullPath")
    void deleteByFullPath(@Param("fullPath") String fullPath);
}
